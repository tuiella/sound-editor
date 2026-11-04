// 게임에 넣는 재생기(sound-runtime.js)를 따로 묶는다. 편집기가 내보내기 묶음에 이 파일을 넣는다
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'public/runtime',
    emptyOutDir: true,
    minify: false,
    lib: { entry: 'src/engine/runtime.ts', formats: ['es'], fileName: () => 'sound-runtime.js' },
  },
});
