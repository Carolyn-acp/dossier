import { ref } from 'vue'
import type { ParsedResume } from '@/types/schemas'

/** Download-as-PDF state for a button: `busy` while rendering, `error` if it failed. */
export function useResumePdf() {
  const busy = ref(false)
  const error = ref('')

  async function download(resume: ParsedResume) {
    busy.value = true
    error.value = ''
    try {
      const { downloadResumePdf } = await import('@/lib/resumePdf')
      await downloadResumePdf(resume)
    } catch (err) {
      error.value = `Could not create the PDF: ${err instanceof Error ? err.message : String(err)}`
    } finally {
      busy.value = false
    }
  }

  return { busy, error, download }
}
