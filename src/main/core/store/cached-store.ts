import Store from 'electron-store';
import fs from 'node:fs';
import log from 'electron-log';

const scopeLog = log.scope('CachedStore');

type TStoreData = Record<string, any>;
type TStoreOptions<T extends TStoreData> = NonNullable<ConstructorParameters<typeof Store<T>>[0]>;

export type TCachedStoreOptions<T extends TStoreData> = TStoreOptions<T> & {
  writeDelay?: number;
};

const deferredStores = new Set<{ flush(): void }>();

export function flushStores(): void {
  for (const store of deferredStores) {
    try {
      store.flush();
    } catch (error) {
      scopeLog.error('Could not flush a store:', error);
    }
  }
}

function isSimplePath(key: unknown): key is string {
  return typeof key === 'string' && !/[\\[\]]/.test(key);
}

function withValue(target: unknown, [key, ...rest]: string[], value: unknown): TStoreData {
  const copy: TStoreData =
    typeof target === 'object' && target !== null ? { ...(target as TStoreData) } : {};
  copy[key] = rest.length === 0 ? value : withValue(copy[key], rest, value);
  return copy;
}

class CachedStoreBase extends Store<TStoreData> {
  private _cache: TStoreData | null = null;
  private _stamp: string | null = null;
  private _dirty = false;
  private _version = 0;
  private _timer: ReturnType<typeof setTimeout> | null = null;
  private readonly _writeDelay: number;

  constructor({ writeDelay = 0, ...options }: TCachedStoreOptions<TStoreData>) {
    super(options);
    this._writeDelay = writeDelay;
    if (writeDelay > 0) {
      deferredStores.add(this);
    }
  }

  override get store(): TStoreData {
    if (this._dirty && this._cache) {
      return this._cache;
    }

    const stamp = this._fileStamp();
    if (!this._cache || stamp === null || stamp !== this._stamp) {
      this._cache = super.store;
      this._stamp = stamp;
    }
    return this._cache;
  }

  override set store(value: TStoreData) {
    if (this._writeDelay > 0) {
      this._defer({ ...value });
      return;
    }
    super.store = value;
    this._cache = null;
  }

  override get(key: string, defaultValue?: unknown): any {
    if (!isSimplePath(key)) {
      return super.get(key, defaultValue);
    }

    let value: any = this.store;
    for (const part of key.split('.')) {
      if (typeof value !== 'object' || value === null || !Object.hasOwn(value, part)) {
        return defaultValue;
      }
      value = value[part];
    }
    return value === undefined ? defaultValue : value;
  }

  override set(key: any, value?: unknown): void {
    if (this._writeDelay > 0 && isSimplePath(key) && value !== undefined) {
      this._defer(withValue(this.store, key.split('.'), value));
      return;
    }
    this.flush();
    super.set(key, value);
    this._cache = null;
  }

  override delete(key: string): void {
    this.flush();
    super.delete(key);
    this._cache = null;
  }

  override clear(): void {
    this.flush();
    super.clear();
    this._cache = null;
  }

  flush(): void {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (!this._dirty || !this._cache) {
      return;
    }
    super.store = this._cache;
    this._dirty = false;
    this._stamp = this._fileStamp();
  }

  private _defer(value: TStoreData): void {
    this._cache = value;
    this._dirty = true;
    this._version++;

    if (this._timer) {
      return;
    }
    this._timer = setTimeout(() => {
      this._timer = null;
      void this._flushInBackground();
    }, this._writeDelay);
    this._timer.unref();
  }

  private async _flushInBackground(): Promise<void> {
    const version = this._version;
    let temporary: string | null = null;

    try {
      const target = fs.realpathSync(this.path);
      const { mode } = fs.statSync(target);
      temporary = `${target}.${process.pid}-${version}.tmp`;

      const file = await fs.promises.open(temporary, 'w', mode);
      try {
        await file.writeFile(JSON.stringify(this._cache, undefined, '\t'));
        await file.sync();
      } finally {
        await file.close();
      }

      if (!this._dirty || version !== this._version) {
        fs.rmSync(temporary, { force: true });
        return;
      }

      fs.renameSync(temporary, target);
      this._dirty = false;
      this._stamp = this._fileStamp();
    } catch (error) {
      scopeLog.warn(`Background write of ${this.path} failed, writing it directly:`, error);
      if (temporary) {
        fs.rmSync(temporary, { force: true });
      }
      try {
        this.flush();
      } catch (flushError) {
        scopeLog.error(`Could not write ${this.path}:`, flushError);
      }
    }
  }

  private _fileStamp(): string | null {
    const stats = fs.statSync(this.path, { bigint: true, throwIfNoEntry: false });
    return stats ? `${stats.ino}-${stats.size}-${stats.mtimeNs}` : null;
  }
}

export type CachedStore<T extends TStoreData> = Store<T> & { flush(): void };

export const CachedStore = CachedStoreBase as unknown as new <T extends TStoreData>(
  options: TCachedStoreOptions<T>,
) => CachedStore<T>;
