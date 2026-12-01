import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { cpSync } from 'node:fs';

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd());
  const remoteModels = command === 'build' && mode === 'web' && Boolean(env.VITE_WEB_MODEL_BASE_URL?.trim());
  const mobileModels = command === 'build' && mode === 'mobile';
  const filterModels = remoteModels || mobileModels;
  const publicDir = path.resolve(__dirname, 'public');
  const models = path.join(publicDir, 'external/models');
  const runtime = path.join(models, 'mediapipe/wasm');
  const poseStarter = path.join(models, 'mediapipe/pose_landmarker_lite.task');
  const poseV2 = path.join(models, 'v2/mediapipe-pose-lite');
  const engines = path.join(models, 'v2/engines');
  const engineIndex = path.join(models, 'v2/shared-engines.json');
  // 빌드 모드에 따른 base 경로 설정
  const getBase = () => {
    if (mode === 'web') {
      // 사용자 피드백에 따라 'web' 모드일 때 '/cv-val/' 사용
      return '/cv-val/';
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
    publicDir: filterModels ? false : publicDir,
    plugins: [
      react(),
      {
        name: 'copy-platform-public-assets',
        apply: () => filterModels,
        writeBundle({ dir }) {
          if (!dir) throw new Error('Web build output directory is required');
          cpSync(publicDir, dir, {
            recursive: true,
            filter(source) {
              if (mobileModels && (poseV2 === source || poseV2.startsWith(source + path.sep) || source.startsWith(poseV2 + path.sep))) return true;
              if (mobileModels && (source === engineIndex || source === engines || source.startsWith(engines + path.sep))) return true;
              if (source === models || runtime.startsWith(source + path.sep)) return true;
              return !source.startsWith(models + path.sep) ||
                source === runtime || source.startsWith(runtime + path.sep) ||
                (mobileModels && source === poseStarter);
            },
          });
        },
      },
    ],
    base: getBase(),
    build: {
      outDir: 'dist', // capacitor.config.ts의 webDir과 일치해야 합니다.
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@cv-val': path.resolve(__dirname, './@packages/cv-val'),
        '@packages': path.resolve(__dirname, './@packages'),
        '@apps': path.resolve(__dirname, './@apps'),
        '@shared': path.resolve(__dirname, './@shared'),
        'react-native': 'react-native-web',
      },
      // 리액트 인스턴스를 하나로 강제 고정하여 버전 충돌 방지
      dedupe: ['react', 'react-dom'],
    },
  };
});
