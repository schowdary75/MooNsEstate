import { readDwg } from "./dwg"

self.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage(readDwg(data))
  } catch {
    self.postMessage(null)
  }
}
