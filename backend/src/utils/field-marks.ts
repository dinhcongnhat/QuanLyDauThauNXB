import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Đánh dấu chỗ từng trường được điền, chỉ dùng cho màn hình xem trước nhanh.
 * Ba ký tự thuộc vùng dùng riêng của Unicode nên không trùng với chữ người dùng gõ.
 * Văn bản lưu, trình duyệt hay tải về không bao giờ đi qua đường này.
 */
export const MARK_OPEN = '\uE000';
export const MARK_SPLIT = '\uE001';
export const MARK_CLOSE = '\uE002';
const MARKS = /[\uE000-\uE002]/g;

const store = new AsyncLocalStorage<true>();
export const withFieldMarks = <T>(work: () => Promise<T>): Promise<T> => store.run(true, work);
export const markingFields = (): boolean => store.getStore() === true;

/** `value` đã được thoát ký tự XML nếu ghi thẳng vào XML; `row` đếm từ 0. */
export function markField(key: string, value: string, row?: number): string {
  return `${MARK_OPEN}${key.replace(/[\uE000-\uE002<>&#\s]/g, '')}${row === undefined ? '' : `#${row}`}${MARK_SPLIT}${value.replace(MARKS, '')}${MARK_CLOSE}`;
}
