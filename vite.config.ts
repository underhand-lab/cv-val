import { appIcon } from './scripts/app-icon';
import { sourceAliases } from './scripts/source-aliases';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { bundledModelManifests } from './scripts/bundled-model-manifests';
import { copyV3Public } from './scripts/copy-v3-public';

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd());
  const remoteModels = command === 'build' && mode === 'web' && Boolean(env.VITE_WEB_MODEL_BASE_URL?.trim());
  const publicDir = path.resolve(__dirname, 'public');
  // 빌드 모드에 따른 base 경로 설정
  const getBase = () => {
    if (mode === 'web') {
      // 웹 앱은 Pages의 app/ 아래에 배포한다. 루트는 사용 설명서다.
      return '/cv-val/app/';
    }
    // 'mobile' (Capacitor)과 'desktop' (Electron)은 로컬 파일 시스템에서 실행되므로 상대 경로가 필수입니다.
    // 사용자 피드백에 따라 'electron'은 기존에 문제가 없었으므로 './'를 유지하고, 'capacity' 문제 해결을 위해 'mobile'도 './'로 설정합니다.
    if (mode === 'mobile' || mode === 'desktop') {
      return './';
    }
    // 그 외의 모드 (예: 명시되지 않은 개발 모드 등)에 대한 안전한 기본값으로 상대 경로를 사용합니다.
    return './'; 
  };

  return {
    publicDir: command === 'build' ? false : publicDir,
    plugins: [react(), appIcon(), bundledModelManifests(publicDir, command === 'build'),
      copyV3Public(publicDir, remoteModels ? 'remote' : mode === 'mobile' ? 'lite' : 'all', command === 'build')],
    base: getBase(),
    build: {
      outDir: mode === 'mobile' ? 'dist/mobile' : 'dist/web',
    },
    resolve: {
      alias: { ...sourceAliases(__dirname, 'renderer'), 'react-native': 'react-native-web' },
      // 리액트 인스턴스를 하나로 강제 고정하여 버전 충돌 방지
      dedupe: ['react', 'react-dom'],
    },
  };
});
