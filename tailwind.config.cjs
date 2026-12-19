module.exports = {
  purge: { enabled: true, content: ['templates/**/*.html', 'frontend/**/*.{ts,vue}'] },
  prefix: 'u-',
  variants: {},
  corePlugins: [
    'alignItems',
    'display',
    'flex',
    'flexShrink',
    'fontWeight',
    'justifyContent',
    'minWidth',
    'textOverflow',
    'whitespace',
  ],
}
