<script setup lang="ts">
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AppLogo from '@/components/AppLogo.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'

const auth = useAuthStore()
const router = useRouter()

async function signOut() {
  await auth.signOut()
  await router.push({ name: 'login' })
}

const links = [
  { to: '/resume', label: 'Resume' },
  { to: '/jobs', label: 'Jobs' },
  { to: '/fixes', label: 'Fixes' },
  { to: '/applications', label: 'Applications' },
]
</script>

<template>
  <div class="min-h-screen">
    <header class="sticky top-0 z-10 border-b border-line bg-surface/80 backdrop-blur">
      <nav class="mx-auto flex max-w-5xl items-center gap-1 px-6 py-3">
        <RouterLink to="/resume" class="mr-4 flex items-center gap-2.5">
          <AppLogo :size="30" />
          <span class="text-[15px] font-semibold tracking-tight text-fg">Dossier</span>
        </RouterLink>
        <RouterLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          class="rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
          active-class="bg-brand-500/10 !text-accent"
        >
          {{ link.label }}
        </RouterLink>
        <span class="ml-auto hidden text-sm text-fg-subtle sm:inline">{{ auth.user?.email }}</span>
        <ThemeToggle class="ml-2" />
        <button class="btn-ghost btn-sm ml-1" @click="signOut">Sign out</button>
      </nav>
    </header>
    <main class="mx-auto max-w-5xl px-6 py-8">
      <RouterView />
    </main>
  </div>
</template>
