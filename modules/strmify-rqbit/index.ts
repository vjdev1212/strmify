import { requireNativeModule } from 'expo';

export interface StrmifyRqbitModule {
  start(): Promise<string>;
  stop(): Promise<void>;
}

export default requireNativeModule<StrmifyRqbitModule>('StrmifyRqbit');
