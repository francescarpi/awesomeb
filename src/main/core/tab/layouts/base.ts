import { Rectangle } from 'electron';
import { EIcon, getIcon } from '@/menu/utils';
import { LAYOUT_MARGIN } from '~/constants';
import type { ISplitDivider, ISplitSizes } from '~/types';

export class LayoutBase {
  public readonly id: string = 'base';
  public readonly label: string = 'Basae';
  public readonly icon: string = getIcon(EIcon.Divider);

  protected readonly MARGIN = LAYOUT_MARGIN / 2;

  calculateBounds(
    _availableArea: Rectangle,
    _totalTabs: number,
    _tabNumber: number,
    _sizes: ISplitSizes,
  ): Rectangle {
    return {
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    };
  }

  calculateDividers(
    _availableArea: Rectangle,
    _totalTabs: number,
    _sizes: ISplitSizes,
  ): ISplitDivider[] {
    return [];
  }

  protected split(length: number, percent: number): number {
    return Math.round((length * percent) / 100);
  }
}
