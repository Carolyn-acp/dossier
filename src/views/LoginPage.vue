<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AppLogo from '@/components/AppLogo.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const mode = ref<'signin' | 'signup'>('signin')
const email = ref('')
const password = ref('')
const loading = ref(false)
const error = ref<string | null>(null)
const info = ref<string | null>(null)

async function google() {
  error.value = null
  try {
    await auth.signInWithGoogle()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function submit() {
  loading.value = true
  error.value = null
  info.value = null
  try {
    if (mode.value === 'signin') {
      await auth.signIn(email.value, password.value)
    } else {
      const needsConfirmation = await auth.signUp(email.value, password.value)
      if (needsConfirmation) {
        info.value = 'Check your email to confirm your account, then sign in.'
        mode.value = 'signin'
        return
      }
    }
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/resume'
    await router.push(redirect)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div
    class="relative flex min-h-screen flex-col items-center justify-center bg-[radial-gradient(ellipse_at_top,var(--color-glow),transparent_65%)] px-4 py-12"
  >
    <ThemeToggle class="absolute top-4 right-4" />
    <div class="mb-8 text-center">
      <AppLogo :size="48" class="mx-auto mb-3 drop-shadow-sm" />
      <p class="text-xl font-semibold text-fg">Dossier</p>
      <p class="mt-1 text-sm text-fg-subtle">
        Tailor your resume, prepare applications, and stay in control of every submission.
      </p>
    </div>

    <form class="card w-full max-w-sm space-y-4 p-5 sm:p-6" @submit.prevent="submit">
      <h1 class="text-lg font-semibold">
        {{ mode === 'signin' ? 'Sign in' : 'Create your account' }}
      </h1>

      <button type="button" class="btn-secondary w-full" @click="google">
        <svg class="size-4" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.1A6.6 6.6 0 0 1 5.49 12c0-.73.13-1.44.35-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.9 10.9 0 0 0 12 1 11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"
          />
        </svg>
        Continue with Google
      </button>

      <div class="flex items-center gap-3 text-xs text-fg-faint">
        <span class="h-px flex-1 bg-line" />or use email<span class="h-px flex-1 bg-line" />
      </div>

      <div>
        <label class="field-label" for="email">Email</label>
        <input
          id="email"
          v-model="email"
          type="email"
          required
          placeholder="you@example.com"
          autocomplete="email"
          class="input"
        />
      </div>
      <div>
        <label class="field-label" for="password">Password</label>
        <input
          id="password"
          v-model="password"
          type="password"
          required
          minlength="6"
          placeholder="At least 6 characters"
          :autocomplete="mode === 'signin' ? 'current-password' : 'new-password'"
          class="input"
        />
      </div>

      <p v-if="error" class="alert-error">{{ error }}</p>
      <p v-if="info" class="alert-success">{{ info }}</p>

      <button type="submit" :disabled="loading" class="btn-primary w-full">
        {{ loading ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Sign up' }}
      </button>
      <p class="text-center text-sm text-fg-subtle">
        {{ mode === 'signin' ? 'No account?' : 'Already have an account?' }}
        <button type="button" class="link" @click="mode = mode === 'signin' ? 'signup' : 'signin'">
          {{ mode === 'signin' ? 'Sign up' : 'Sign in' }}
        </button>
      </p>
    </form>
  </div>
</template>
