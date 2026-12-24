import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'

/**
 * Module boundaries (see docs/architecture.md). Dependencies point one way:
 * app -> features / server -> lib. A feature may use `diagnostics`, never another tool.
 */
const boundary = (files, group, message) => ({
  files,
  ignores: ['**/*.test.{ts,tsx}'],
  rules: { 'no-restricted-imports': ['error', { patterns: [{ group, message }] }] },
})

const APP_AND_SERVER = ['@/app/*', '@/server/*', '**/server/**']
const boundaries = [
  boundary(
    ['src/lib/**/*.{ts,tsx}'],
    [...APP_AND_SERVER, '@/features/*', '@/components/*'],
    'src/lib is shared by everything, so it may not depend on the app, features, components or server.'
  ),
  boundary(
    ['src/server/**/*.{ts,tsx}'],
    ['@/app/*', '@/features/*', '@/components/*'],
    'src/server may only use src/lib.'
  ),
  boundary(
    ['src/app/api/**/*.{ts,tsx}'],
    ['@/features/*', '@/components/*'],
    'API routes may only use src/server and src/lib.'
  ),
  boundary(
    ['src/components/**/*.{ts,tsx}'],
    [...APP_AND_SERVER, '@/features/pdf-to-markdown/**', '@/features/merge-markdown/**'],
    'Shared components may only use src/lib and features/diagnostics.'
  ),
  boundary(
    ['src/features/diagnostics/**/*.{ts,tsx}'],
    [...APP_AND_SERVER, '@/features/pdf-to-markdown/**', '@/features/merge-markdown/**'],
    'Diagnostics may not depend on a tool.'
  ),
  boundary(
    ['src/features/merge-markdown/**/*.{ts,tsx}'],
    [...APP_AND_SERVER, '@/features/pdf-to-markdown/**'],
    'A tool may not depend on the app, the server or another tool.'
  ),
  boundary(
    ['src/features/pdf-to-markdown/**/*.{ts,tsx}'],
    [...APP_AND_SERVER, '@/features/merge-markdown/**'],
    'A tool may not depend on the app, the server or another tool.'
  ),
  // Replaces the rule above for the page, so it repeats that rule's patterns
  boundary(
    ['src/features/pdf-to-markdown/*.tsx', 'src/features/pdf-to-markdown/{components,hooks}/**/*.{ts,tsx}'],
    [...APP_AND_SERVER, '@/features/merge-markdown/**', '**/conversion/*'],
    "Use the conversion engine through './conversion' only; its files are internal."
  ),
]

const eslintConfig = [
  ...nextCoreWebVitals,
  {
    files: ['src/**/*.{ts,tsx}'],
    // capture/console.ts wraps the console methods by name, which the rule reports
    ignores: ['**/*.test.{ts,tsx}', 'src/test/**', 'src/features/diagnostics/capture/console.ts'],
    rules: { 'no-console': ['error', { allow: ['warn', 'error'] }] },
  },
  ...boundaries,
  {
    ignores: ['.next/**', 'node_modules/**', 'coverage/**', 'next-env.d.ts'],
  },
]

export default eslintConfig
