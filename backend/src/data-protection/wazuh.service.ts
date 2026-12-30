import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface AlertQuery { group?: string; level?: string; from?: string; to?: string; q?: string; page?: string }
const INDEX = '/wazuh-alerts-*/_search?ignore_unavailable=true&allow_no_indices=true';
const PAGE = 30;
const HOUR = 3_600_000;
/** OpenSearch chỉ cho lật tới dòng thứ 10.000. */
const REACH = 10_000;

/** Đọc cảnh báo từ Wazuh bằng tài khoản chỉ đọc. Ứng dụng không sửa hay xóa được gì bên Wazuh. */
@Injectable()
export class WazuhService {
  private ca?: Promise<Buffer>;
  constructor(private readonly prisma: PrismaService) {}

  get installed() { return Boolean(process.env.WAZUH_INDEXER_URL); }

  private async call(path: string, body?: object): Promise<any> {
    if (!this.installed) throw new ServiceUnavailableException('Chưa cài Wazuh');
    const file = process.env.WAZUH_CA_FILE;
    try {
      if (file) this.ca ||= readFile(file);
      const ca = await this.ca;
      const url = new URL(path, process.env.WAZUH_INDEXER_URL);
      const auth = Buffer.from(`${process.env.WAZUH_READER_USER || 'qldt_reader'}:${process.env.WAZUH_READER_PASSWORD || ''}`).toString('base64');
      const payload = body ? JSON.stringify(body) : undefined;
      return await new Promise((resolve, reject) => {
        // Chứng chỉ do setup.sh tự cấp, nên kiểm theo đúng CA đó và đúng tên máy.
        const req = request(url, { method: payload ? 'POST' : 'GET', ca, servername: process.env.WAZUH_SERVER_NAME || 'wazuh.indexer', timeout: 8000, headers: { Authorization: `Basic ${auth}`, ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) } }, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk) => chunks.push(chunk)); res.on('error', reject);
          res.on('end', () => { if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`)); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (error) { reject(error); } });
        });
        req.on('timeout', () => req.destroy(new Error('Quá thời gian chờ'))); req.on('error', reject); req.end(payload);
      });
    } catch (error: any) {
      this.ca = undefined;
      console.warn('[Wazuh] Không đọc được cảnh báo:', error?.code || error?.message);
      throw new ServiceUnavailableException('Không kết nối được Wazuh');
    }
  }

  private filters(query: AlertQuery): object[] {
    const date = (value: string | undefined, end: boolean) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T${end ? '23:59:59.999' : '00:00:00.000'}+07:00` : undefined);
    const [from, to] = [date(query.from, false), date(query.to, true)];
    const minimum = Number(query.level);
    const text = query.q?.trim().slice(0, 120);
    return [
      ...(query.group === 'qldt' ? [{ term: { 'rule.groups': 'qldt' } }] : query.group === 'sensitive' ? [{ term: { 'rule.groups': 'qldt_sensitive' } }] : query.group === 'other' ? [{ bool: { must_not: { term: { 'rule.groups': 'qldt' } } } }] : []),
      ...(minimum >= 1 && minimum <= 15 ? [{ range: { 'rule.level': { gte: minimum } } }] : []),
      ...(from || to ? [{ range: { timestamp: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } }] : []),
      ...(text ? [{ bool: { minimum_should_match: 1, should: [{ match_phrase: { 'rule.description': text } }, ...['data.user_email', 'data.srcip', 'data.path', 'rule.id', 'agent.name'].map((field) => ({ wildcard: { [field]: { value: `*${text.replace(/[*?\\]/g, '\\$&')}*`, case_insensitive: true } } }))] } }] : []),
    ];
  }

  async alerts(query: AlertQuery) {
    const page = Math.min(Math.floor(REACH / PAGE), Math.max(1, Math.floor(Number(query.page)) || 1));
    const reply = await this.call(INDEX, { size: PAGE, from: (page - 1) * PAGE, track_total_hits: true, sort: [{ timestamp: 'desc' }], query: { bool: { filter: this.filters(query) } } });
    const rows = reply.hits.hits.map(({ _id, _source: item }: any) => ({
      id: _id, at: item.timestamp, level: item.rule?.level ?? 0, rule: item.rule?.id, description: item.rule?.description || '', repeated: item.rule?.firedtimes, email: item.data?.user_email || null,
      ip: item.data?.srcip || null, path: item.data?.path || item.data?.url || null, files: item.data?.files || null, sensitive: item.data?.sensitive || null, agent: item.agent?.id === '000' ? null : item.agent?.name || null, groups: item.rule?.groups || [],
    }));
    const people = await this.prisma.user.findMany({ where: { email: { in: Array.from(new Set(rows.map((row: any) => row.email).filter(Boolean))) as string[] } }, select: { email: true, name: true } });
    const names = new Map(people.map((item) => [item.email, item.name]));
    return { items: rows.map((row: any) => ({ ...row, user: names.get(row.email) || null })), total: reply.hits.total.value, page, limit: PAGE, reach: REACH };
  }

  /** Số liệu cho đầu trang: 24 giờ qua theo mức, bảy ngày theo ngày, người và luật nổi bật. */
  async overview() {
    if (!this.installed) return { installed: false, connected: false };
    try {
      const week = { range: { timestamp: { gte: 'now-6d/d', time_zone: '+07:00' } } };
      const days = Array.from({ length: 7 }, (_, index) => new Date(Date.now() + 7 * HOUR - (6 - index) * 24 * HOUR).toISOString().slice(0, 10));
      const qldt = { term: { 'rule.groups': 'qldt' } };
      const [reply, health] = await Promise.all([this.call(INDEX, {
        size: 0, aggs: {
          last: { max: { field: 'timestamp' } }, app: { filter: qldt, aggs: { last: { max: { field: 'timestamp' } } } },
          day: { filter: { range: { timestamp: { gte: 'now-24h' } } }, aggs: { high: { filter: { range: { 'rule.level': { gte: 10 } } } }, middle: { filter: { range: { 'rule.level': { gte: 7, lt: 10 } } } } } },
          week: { filter: week, aggs: {
            days: { date_histogram: { field: 'timestamp', calendar_interval: 'day', time_zone: '+07:00', format: 'yyyy-MM-dd', min_doc_count: 0, extended_bounds: { min: days[0], max: days[6] } }, aggs: { serious: { filter: { range: { 'rule.level': { gte: 7 } } } } } },
            serious: { filter: { range: { 'rule.level': { gte: 7 } } }, aggs: { users: { terms: { field: 'data.user_email', size: 5 } }, rules: { terms: { field: 'rule.id', size: 5 }, aggs: { sample: { top_hits: { size: 1, _source: ['rule.description', 'rule.level'] } } } } } },
            agents: { terms: { field: 'agent.name', size: 50 } },
          } },
        },
      }), this.call('/_cluster/health')]);
      const found = reply.aggregations;
      return {
        installed: true, connected: true, healthy: health.status !== 'red', lastAt: found.last?.value_as_string || null, lastAppAt: found.app?.last?.value_as_string || null,
        day: { total: found.day?.doc_count || 0, high: found.day?.high.doc_count || 0, middle: found.day?.middle.doc_count || 0 },
        days: (found.week?.days.buckets || []).map((item: any) => ({ date: item.key_as_string, total: item.doc_count, serious: item.serious.doc_count })),
        users: (found.week?.serious.users.buckets || []).map((item: any) => ({ email: item.key, count: item.doc_count })),
        rules: (found.week?.serious.rules.buckets || []).map((item: any) => ({ id: item.key, count: item.doc_count, level: item.sample.hits.hits[0]?._source.rule.level })),
        agents: (found.week?.agents.buckets || []).map((item: any) => item.key).filter((name: string) => name !== 'wazuh.manager'),
      };
    } catch { return { installed: true, connected: false }; }
  }
}
