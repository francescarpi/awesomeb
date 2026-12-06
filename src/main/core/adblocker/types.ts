import type { Session } from 'electron';
import type { IAdBlockerDomFeatures } from '~/types';

export interface ICosmeticsRequest {
  session: Session;
  url: string;
  frameId?: number;
  processId?: number;
  features?: IAdBlockerDomFeatures;
}
