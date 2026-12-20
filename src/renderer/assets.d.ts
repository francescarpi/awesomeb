/// <reference types="vite/types/importMeta.d.ts" />

declare module '*.png' {
  const content: { src: string; width: number; height: number; format: string };
  export default content;
}

declare module '*.css' {}
