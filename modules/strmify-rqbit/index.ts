import { requireNativeModule } from 'expo';

export interface StrmifyRqbitModule {
  prepareDownloads?(temporaryHashes: string[]): Promise<string>;
  start(): Promise<string>;
  stop(): Promise<void>;
}

export default requireNativeModule<StrmifyRqbitModule>('StrmifyRqbit');
