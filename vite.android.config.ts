import { mergeConfig } from 'vite'
import web from './vite.config.ts'

// In an APK every initial ES chunk is a separate WebView resource interception.
// Group only modules Rolldown already classified as statically required by the
// entry. Do not pull lazy routes into the launch or change browser/PWA packaging.
export default mergeConfig(web, {
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'entry-vendor', tags: ['$initial'], test: /[\\/]node_modules[\\/]/ },
            { name: 'entry-client', tags: ['$initial'], test: /[\\/]src[\\/]/ },
          ],
        },
      },
    },
  },
})
