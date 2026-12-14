import type { WriteTarget } from '../shared/export/structure';

/**
 * "Edit in Write" from the Format previews: the preview leaves the block it wants shown here, asks the shell to show Write, and Write
 * (the same window, in its other mode) takes the request when it appears.
 */
export interface WriteRequest extends WriteTarget {
  /** The Book's manuscript file. */
  file: string;
}

let pending: WriteRequest | null = null;
export const requestWrite = (r: WriteRequest): void => void (pending = r);
export const takeWriteRequest = (): WriteRequest | null => {
  const r = pending;
  pending = null;
  return r;
};
