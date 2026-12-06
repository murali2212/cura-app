import { mkdir, readdir, rm, stat, writeFile, readFile } from 'node:fs/promises';
import { join, normalize, resolve, sep } from 'node:path';

export interface DriveEntry { name: string; path: string; isFolder: boolean; size: number; modifiedAt: string }

/** Where a user's Cloud Drive (D:) lives. Each user gets an isolated prefix. */
export interface StorageProvider {
  readonly name: string;
  list(userId: string, path: string): Promise<DriveEntry[]>;
  put(userId: string, path: string, data: Buffer): Promise<void>;
  get(userId: string, path: string): Promise<Buffer>;
  mkdir(userId: string, path: string): Promise<void>;
  remove(userId: string, path: string): Promise<void>;
  /** DPDP erasure: delete everything stored for the user. */
  removeAll(userId: string): Promise<void>;
  usage(userId: string): Promise<number>;
  /** Every file and folder, for search. */
  walk(userId: string): Promise<DriveEntry[]>;
}

/** Rejects "..", absolute paths and anything that escapes the user's folder. */
export function cleanPath(p: string): string {
  const parts = String(p || '').replace(/\\/g, '/').split('/').filter((s) => s && s !== '.');
  if (parts.some((s) => s === '..' || s.includes('\0'))) throw new Error('bad path');
  return parts.join('/');
}

const safeUser = (u: string) => { if (!/^[a-zA-Z0-9-]+$/.test(u)) throw new Error('bad user'); return u; };

/** Files on this computer's disk. The default, so the app runs with no cloud account. */
export class LocalDiskStorage implements StorageProvider {
  readonly name = 'local';
  constructor(private root: string) {}
  private dir(userId: string, p = '') {
    const base = resolve(this.root, safeUser(userId));
    const full = resolve(base, normalize(cleanPath(p)));
    if (full !== base && !full.startsWith(base + sep)) throw new Error('bad path');
    return full;
  }
  async list(userId: string, p: string) {
    const d = this.dir(userId, p);
    await mkdir(d, { recursive: true });
    const names = await readdir(d);
    const out: DriveEntry[] = [];
    for (const name of names) {
      const s = await stat(join(d, name));
      out.push({ name, path: cleanPath(p + '/' + name), isFolder: s.isDirectory(), size: s.isDirectory() ? await this.size(join(d, name)) : s.size, modifiedAt: s.mtime.toISOString() });
    }
    return out.sort((a, b) => Number(b.isFolder) - Number(a.isFolder) || a.name.localeCompare(b.name));
  }
  async put(userId: string, p: string, data: Buffer) {
    const f = this.dir(userId, p);
    await mkdir(resolve(f, '..'), { recursive: true });
    await writeFile(f, data);
  }
  async get(userId: string, p: string) { return readFile(this.dir(userId, p)); }
  async mkdir(userId: string, p: string) { await mkdir(this.dir(userId, p), { recursive: true }); }
  async remove(userId: string, p: string) {
    if (!cleanPath(p)) throw new Error('bad path');
    await rm(this.dir(userId, p), { recursive: true, force: true });
  }
  async removeAll(userId: string) { await rm(this.dir(userId), { recursive: true, force: true }); }
  async usage(userId: string) { return this.size(this.dir(userId)); }
  async walk(userId: string) {
    const out: DriveEntry[] = [];
    const go = async (p: string) => {
      for (const e of await this.list(userId, p)) { out.push(e); if (e.isFolder && out.length < 5000) await go(e.path); }
    };
    await go('');
    return out;
  }
  private async size(d: string): Promise<number> {
    let total = 0;
    let names: string[] = [];
    try { names = await readdir(d); } catch { return 0; }
    for (const n of names) {
      const s = await stat(join(d, n));
      total += s.isDirectory() ? await this.size(join(d, n)) : s.size;
    }
    return total;
  }
}

/**
 * AWS S3 (or any S3-compatible store such as IBEE object storage).
 * Loaded only when STORAGE=s3, so the AWS SDK is optional.
 */
export async function makeS3Storage(bucket: string, region: string): Promise<StorageProvider> {
  const s3 = await import('@aws-sdk/client-s3');
  // DPDP s.16: personal data stays in India.
  if (!/^ap-south-(1|2)$/.test(region) && !process.env.S3_ENDPOINT) console.warn(`[cura] WARNING: S3 region ${region} is outside India. Use ap-south-1 (Mumbai).`);
  const client = new s3.S3Client({ region, endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: !!process.env.S3_ENDPOINT });
  const key = (u: string, p: string) => `users/${safeUser(u)}/${cleanPath(p)}`;
  const listAll = async (prefix: string) => {
    const out: { Key?: string; Size?: number; LastModified?: Date }[] = [];
    let token: string | undefined;
    do {
      const r = await client.send(new s3.ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
      out.push(...(r.Contents || []));
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return out;
  };
  return {
    name: 's3',
    async list(u, p) {
      const prefix = key(u, p) ? key(u, p).replace(/\/?$/, '/') : `users/${safeUser(u)}/`;
      const r = await client.send(new s3.ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, Delimiter: '/' }));
      const folders = (r.CommonPrefixes || []).map((c) => { const name = c.Prefix!.slice(prefix.length).replace(/\/$/, ''); return { name, path: cleanPath(p + '/' + name), isFolder: true, size: 0, modifiedAt: '' }; });
      const files = (r.Contents || []).filter((o) => o.Key !== prefix && !o.Key!.endsWith('/.keep')).map((o) => { const name = o.Key!.slice(prefix.length); return { name, path: cleanPath(p + '/' + name), isFolder: false, size: o.Size || 0, modifiedAt: o.LastModified?.toISOString() || '' }; });
      return [...folders, ...files];
    },
    async put(u, p, data) { await client.send(new s3.PutObjectCommand({ Bucket: bucket, Key: key(u, p), Body: data, ServerSideEncryption: 'AES256' })); },
    async get(u, p) {
      const r = await client.send(new s3.GetObjectCommand({ Bucket: bucket, Key: key(u, p) }));
      return Buffer.from(await r.Body!.transformToByteArray());
    },
    async mkdir(u, p) { await client.send(new s3.PutObjectCommand({ Bucket: bucket, Key: key(u, p) + '/.keep', Body: '', ServerSideEncryption: 'AES256' })); },
    async remove(u, p) {
      for (const o of await listAll(key(u, p))) await client.send(new s3.DeleteObjectCommand({ Bucket: bucket, Key: o.Key! }));
    },
    async removeAll(u) {
      for (const o of await listAll(`users/${safeUser(u)}/`)) await client.send(new s3.DeleteObjectCommand({ Bucket: bucket, Key: o.Key! }));
    },
    async usage(u) { return (await listAll(`users/${safeUser(u)}/`)).reduce((t, o) => t + (o.Size || 0), 0); },
    async walk(u) {
      const base = `users/${safeUser(u)}/`;
      return (await listAll(base)).filter((o) => !o.Key!.endsWith('/.keep')).map((o) => { const path = o.Key!.slice(base.length); return { name: path.split('/').pop()!, path, isFolder: false, size: o.Size || 0, modifiedAt: o.LastModified?.toISOString() || '' }; });
    }
  };
}
