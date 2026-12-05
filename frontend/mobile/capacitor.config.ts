import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.underhandlab.cvval',
  appName: 'cv-val',
  webDir: 'dist/mobile',
  ios: { path: 'frontend/mobile/ios' },
  android: { path: 'frontend/mobile/android' },
};

export default config;
