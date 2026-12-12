import { defineConfig } from 'vite'
import uni from '@dcloudio/vite-plugin-uni'
import { readFileSync } from 'node:fs'

export default defineConfig({
  plugins: [
    {
      name: 'vant-icon-font',
      enforce: 'pre',
      transform(source, id) {
        if (!id.endsWith('/App.vue')) return
        const icons = readFileSync('node_modules/@vant/weapp/dist/icon/index.wxss', 'utf8')
          .replace(/^@import[^;]+;/, '')
          .replace(/url\(\/\//g, 'url(https://')
          .split(':host')[0]
        return source.replace('/* VANT_ICONS */', icons)
      },
    },
    uni(),
  ],
})
