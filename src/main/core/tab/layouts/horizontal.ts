import { LayoutBase } from './base';
import { Rectangle } from 'electron';
import { EIcon, getIcon } from '@/menu/utils';
import type { ISplitDivider, ISplitSizes } from '~/types';

export class LayoutHorizontal extends LayoutBase {
  public readonly id: string = 'horizontal';
  public readonly label: string = 'Horizontal';
  public readonly icon: string = getIcon(EIcon.Horizontal);

  calculateBounds(
    availableArea: Rectangle,
    totalTabs: number,
    tabNumber: number,
    sizes: ISplitSizes,
  ): Rectangle {
    const { x: ax, y: ay, width: totalWidth, height: totalHeight } = availableArea;
    const primaryHeight = this.split(totalHeight, sizes.primary);
    const secondaryWidth = this.split(totalWidth, sizes.secondary);

    if (totalTabs === 1) {
      return { x: ax, y: ay, width: totalWidth, height: totalHeight };
    }

    if (totalTabs === 2) {
      if (tabNumber === 1) {
        return { x: ax, y: ay, width: totalWidth, height: primaryHeight - this.MARGIN };
      }
      return {
        x: ax,
        y: ay + primaryHeight + this.MARGIN,
        width: totalWidth,
        height: totalHeight - primaryHeight - this.MARGIN,
      };
    }

    if (totalTabs === 3) {
      if (tabNumber === 1) {
        return {
          x: ax,
          y: ay,
          width: secondaryWidth - this.MARGIN,
          height: primaryHeight - this.MARGIN,
        };
      }
      if (tabNumber === 2) {
        return {
          x: ax,
          y: ay + primaryHeight + this.MARGIN,
          width: secondaryWidth - this.MARGIN,
          height: totalHeight - primaryHeight - this.MARGIN,
        };
      }
      return {
        x: ax + secondaryWidth + this.MARGIN,
        y: ay,
        width: totalWidth - secondaryWidth - this.MARGIN,
        height: totalHeight,
      };
    }

    const tabWidth = Math.round(totalWidth / totalTabs);
    return {
      x: ax + (tabNumber - 1) * tabWidth,
      y: ay,
      width: tabWidth - this.MARGIN,
      height: totalHeight,
    };
  }

  calculateDividers(
    availableArea: Rectangle,
    totalTabs: number,
    sizes: ISplitSizes,
  ): ISplitDivider[] {
    const { x: ax, y: ay, width: totalWidth, height: totalHeight } = availableArea;
    const primaryHeight = this.split(totalHeight, sizes.primary);
    const secondaryWidth = this.split(totalWidth, sizes.secondary);

    if (totalTabs !== 2 && totalTabs !== 3) {
      return [];
    }

    const primary: ISplitDivider = {
      id: 'primary',
      orientation: 'horizontal',
      bounds: {
        x: ax,
        y: ay + primaryHeight - this.MARGIN,
        width: totalTabs === 2 ? totalWidth : secondaryWidth - this.MARGIN,
        height: this.MARGIN * 2,
      },
      start: ay,
      length: totalHeight,
    };

    if (totalTabs === 2) {
      return [primary];
    }

    return [
      primary,
      {
        id: 'secondary',
        orientation: 'vertical',
        bounds: {
          x: ax + secondaryWidth - this.MARGIN,
          y: ay,
          width: this.MARGIN * 2,
          height: totalHeight,
        },
        start: ax,
        length: totalWidth,
      },
    ];
  }
}
