const MAX_DIMENSION = 512
const MAX_BYTES = 2 * 1024 * 1024

/**
 * 把用户选择的头像图片等比压缩到最长边 512px 的 JPEG。
 * 无法解码或不支持 Canvas 时回退到原文件（仍会经过服务端 2MB 限制）。
 */
export async function compressAvatar(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) {
    throw new Error('仅支持 jpeg/png/webp 图片')
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('仅支持 jpeg/png/webp 图片')
  }
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.drawImage(bitmap, 0, 0, width, height)
    bitmap.close?.()
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86))
    if (!blob) return file
    if (blob.size > MAX_BYTES) throw new Error('头像大小不能超过 2MB')
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch (err) {
    if (err instanceof Error && err.message.includes('2MB')) throw err
    if (err instanceof Error && err.message.includes('仅支持')) throw err
    if (file.size > MAX_BYTES) throw new Error('头像大小不能超过 2MB')
    return file
  }
}
