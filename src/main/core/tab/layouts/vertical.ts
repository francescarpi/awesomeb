import { LayoutBase } from './base';
import { Rectangle } from 'electron';
import { EIcon, getIcon } from '@/menu/utils';
import type { ISplitDivider, ISplitSizes } from '~/types';

export class LayoutVertical extends LayoutBase {
  public readonly id: string = 'vertical';
  public readonly label: string = 'Vertical';
  public readonly icon: string = getIcon(EIcon.Vertical);

  calculateBounds(
    availableArea: Rectangle,
    totalTabs: number,
    tabNumber: number,
    sizes: ISplitSizes,
  ): Rectangle {
    const { x: ax, y: ay, width: totalWidth, height: totalHeight } = availableArea;
    const primaryWidth = this.split(totalWidth, sizes.primary);
    const secondaryHeight = this.split(totalHeight, sizes.secondary);

    if (totalTabs === 1) {
      return { x: ax, y: ay, width: totalWidth, height: totalHeight };
    }

    if (totalTabs === 2) {
      if (tabNumber === 1) {
        return { x: ax, y: ay, width: primaryWidth - this.MARGIN, height: totalHeight };
      }
      return {
        x: ax + primaryWidth + this.MARGIN,
        y: ay,
        width: totalWidth - primaryWidth - this.MARGIN,
        height: totalHeight,
      };
    }

    if (totalTabs === 3) {
      if (tabNumber === 1) {
        return {
          x: ax,
          y: ay,
          width: primaryWidth - this.MARGIN,
          height: secondaryHeight - this.MARGIN,
        };
      }
      if (tabNumber === 2) {
        return {
          x: ax + primaryWidth + this.MARGIN,
          y: ay,
          width: totalWidth - primaryWidth - this.MARGIN,
          height: secondaryHeight - this.MARGIN,
        };
      }
      return {
        x: ax,
        y: ay + secondaryHeight + this.MARGIN,
        width: totalWidth,
        height: totalHeight - secondaryHeight - this.MARGIN,
      };
    }

    const tabHeight = Math.round(totalHeight / totalTabs);
    return {
      x: ax,
      y: ay + (tabNumber - 1) * tabHeight,
      width: totalWidth,
      height: tabHeight - this.MARGIN,
    };
  }

  calculateDividers(
    availableArea: Rectangle,
    totalTabs: number,
    sizes: ISplitSizes,
  ): ISplitDivider[] {
    const { x: ax, y: ay, width: totalWidth, height: totalHeight } = availableArea;
    const primaryWidth = this.split(totalWidth, sizes.primary);
    const secondaryHeight = this.split(totalHeight, sizes.secondary);

    if (totalTabs !== 2 && totalTabs !== 3) {
      return [];
    }

    const primary: ISplitDivider = {
      id: 'primary',
      orientation: 'vertical',
      bounds: {
        x: ax + primaryWidth - this.MARGIN,
        y: ay,
        width: this.MARGIN * 2,
        height: totalTabs === 2 ? totalHeight : secondaryHeight - this.MARGIN,
      },
      start: ax,
      length: totalWidth,
    };

    if (totalTabs === 2) {
      return [primary];
    }

    return [
      primary,
      {
        id: 'secondary',
        orientation: 'horizontal',
        bounds: {
          x: ax,
          y: ay + secondaryHeight - this.MARGIN,
          width: totalWidth,
          height: this.MARGIN * 2,
        },
        start: ay,
        length: totalHeight,
      },
    ];
  }
}
