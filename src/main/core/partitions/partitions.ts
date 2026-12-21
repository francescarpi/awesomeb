import { Partition } from './partition';
import { config } from '@/core';
import { adblocker } from '@/core/adblocker';
import { TAB_PRELOAD, BROWSER_PRELOAD, EXTENSION_PRELOAD, WEBSTORE_PRELOAD } from '@/paths';
import type { IConfigPartition, TPartitionId } from '~/types';

export interface IPartitionsSyncResult {
  added: Partition[];
  removed: Partition[];
}

export class Partitions {
  private _internal: Partition | null = null;
  private _default: Partition | null = null;
  private _private: Partition | null = null;
  private _customPartitions: Map<TPartitionId, Partition> = new Map();
  private _knownPartitions: Map<TPartitionId, Partition> = new Map();

  init() {
    this._default = new Partition('Default', '#ffffff', false);
    this._default.registerPreloadScript(TAB_PRELOAD);
    this._default.registerPreloadScript(EXTENSION_PRELOAD);
    this._default.registerPreloadScript(EXTENSION_PRELOAD, 'service-worker');
    this._default.registerPreloadScript(WEBSTORE_PRELOAD);

    this._private = new Partition('Private', '#000000', true);
    this._private.registerPreloadScript(TAB_PRELOAD);

    this._internal = new Partition('Internal', '#00000000', true);
    this._internal.registerPreloadScript(BROWSER_PRELOAD);

    this.sync(config.getProperty('partitions'));

    if (config.adBlockEnabled) {
      adblocker.init(this.allForExtensions.map((partition) => partition.ses));
    }
  }

  sync(partitionConfigs: IConfigPartition[]): IPartitionsSyncResult {
    const previous = this._customPartitions;
    const next: Map<TPartitionId, Partition> = new Map();
    const added: Partition[] = [];
    const reserved = new Set([this._default?.id, this._private?.id, this._internal?.id]);

    for (const partitionConfig of partitionConfigs) {
      if (reserved.has(Partition.idFor(partitionConfig.name, false))) {
        continue;
      }
      const partition = this.getOrCreateCustom(partitionConfig);
      if (next.has(partition.id)) {
        continue;
      }
      partition.name = partitionConfig.name;
      partition.color = partitionConfig.color;
      next.set(partition.id, partition);
      if (!previous.has(partition.id)) {
        added.push(partition);
      }
    }

    const removed = Array.from(previous.values()).filter((partition) => !next.has(partition.id));

    this._customPartitions = next;

    return { added, removed };
  }

  private getOrCreateCustom(partitionConfig: IConfigPartition): Partition {
    const known = this._knownPartitions.get(Partition.idFor(partitionConfig.name, false));
    if (known) {
      return known;
    }

    const partition = new Partition(partitionConfig.name, partitionConfig.color, false);
    partition.registerPreloadScript(TAB_PRELOAD);
    partition.registerPreloadScript(EXTENSION_PRELOAD);
    partition.registerPreloadScript(EXTENSION_PRELOAD, 'service-worker');
    partition.registerPreloadScript(WEBSTORE_PRELOAD);
    this._knownPartitions.set(partition.id, partition);
    return partition;
  }

  get internal(): Partition {
    if (!this._internal) {
      throw new Error('Partitions not initialized');
    }
    return this._internal;
  }

  get default(): Partition {
    if (!this._default) {
      throw new Error('Partitions not initialized');
    }
    return this._default;
  }

  get private(): Partition {
    if (!this._private) {
      throw new Error('Partitions not initialized');
    }
    return this._private;
  }

  get(id: TPartitionId): Partition | null {
    if (id === 'default') {
      return this.default;
    } else if (id === 'private') {
      return this.private;
    }
    return this._customPartitions.get(id) || null;
  }

  get all(): Partition[] {
    return [this.default, this.private, ...this.customPartitions];
  }

  get customPartitions(): Partition[] {
    return Array.from(this._customPartitions.values());
  }

  isInternal(ses: unknown): boolean {
    return this._internal !== null && this._internal.ses === ses;
  }

  get allForExtensions(): Partition[] {
    // Extensions should only have access to the default partition and any custom partitions
    return [this.default, ...this.customPartitions];
  }
}
