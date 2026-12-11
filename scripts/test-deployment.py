"""Validate the actual deployment without logging credentials or tokens."""
import json
import os
import re
from pathlib import Path
import subprocess
import unittest
from urllib.request import urlopen


class DeploymentTest(unittest.TestCase):
    def test_private_env_and_example(self):
        env = Path('.env')
        self.assertTrue(env.is_file())
        self.assertEqual(env.stat().st_mode & 0o077, 0)
        self.assertTrue(Path('.env.example').is_file())
        self.assertEqual(subprocess.run(['git', 'check-ignore', '-q', '.env']).returncode, 0)

    def test_compose_service_secrets_match(self):
        raw = subprocess.check_output(['docker', 'compose', 'config', '--format', 'json'])
        services = json.loads(raw)['services']
        backend = services['backend']['environment']
        self.assertGreaterEqual(len(backend['JWT_SECRET']), 32)
        self.assertEqual(backend['MINIO_SECRET_KEY'], services['minio']['environment']['MINIO_ROOT_PASSWORD'])
        self.assertEqual(backend['ONLYOFFICE_JWT_SECRET'], services['onlyoffice']['environment']['JWT_SECRET'])
        secret_lines = re.findall(r'^\s+(?:JWT_SECRET|ONLYOFFICE_JWT_SECRET): (.+)$', Path('docker-compose.yml').read_text(), re.M)
        self.assertTrue(secret_lines)
        self.assertTrue(all(value.startswith('${') for value in secret_lines))

    def test_health_database_ready(self):
        base = os.environ.get('BASE_URL', 'http://127.0.0.1').rstrip('/')
        with urlopen(base + '/api/health', timeout=15) as response:
            data = json.load(response)
        self.assertEqual(data, {'status': 'ok', 'database': 'ok'})

    def test_filemau_mounted_and_complete(self):
        local = sorted(str(p.relative_to('FileMau')) for p in Path('FileMau').rglob('*.docx'))
        self.assertGreaterEqual(len(local), 43)
        command = "const fs=require('fs'),p=require('path');let a=[];function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){let f=p.join(d,e.name);if(e.isDirectory())walk(f);else if(f.endsWith('.docx'))a.push(p.relative('/app/FileMau',f));}}walk('/app/FileMau');console.log(JSON.stringify(a.sort()));"
        mounted = json.loads(subprocess.check_output(['docker', 'compose', 'exec', '-T', 'backend', 'node', '-e', command]))
        self.assertEqual(mounted, local)


if __name__ == '__main__':
    unittest.main(verbosity=2)
