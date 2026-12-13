import { disconnect } from './common/remote.js'
export default {
  onDestroy() { disconnect() }
}
