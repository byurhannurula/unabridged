// Replaced with package.json's version when the server is bundled (see vite.server.config.ts).
declare const __APP_VERSION__: string | undefined;

export const version: string =
  typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : (process.env.npm_package_version ?? 'dev');
