import { type TPartitionId } from '~/types';
import { session, type Session, app } from 'electron';

export class Partition {
  public readonly id: TPartitionId;
  public readonly ses: Session;

  constructor(
    private _name: string,
    private _color: string,
    private readonly _private: boolean = false,
  ) {
    this.id = Partition.idFor(this._name, this._private);

    this.ses = session.fromPartition(this.id);
    this.ses.setSpellCheckerLanguages([
      'en-US',
      'en-GB',
      `${app.getLocale()}-${app.getLocaleCountryCode()}`,
    ]);
  }

  static idFor(name: string, isPrivate: boolean): TPartitionId {
    const id = name.toLowerCase().replace(/\s+/g, '-');
    return isPrivate ? id : `persist:${id}`;
  }

  get name(): string {
    return this._name;
  }

  set name(name: string) {
    this._name = name;
  }

  get private(): boolean {
    return this._private;
  }

  get color(): string {
    return this._color;
  }

  set color(color: string) {
    this._color = color;
  }

  registerPreloadScript(filePath: string, type: 'frame' | 'service-worker' = 'frame') {
    this.ses.registerPreloadScript({
      type,
      filePath,
    });
  }
}
