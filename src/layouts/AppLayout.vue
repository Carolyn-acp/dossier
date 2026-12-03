<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AppLogo from '@/components/AppLogo.vue'
import ThemeToggle from '@/components/ThemeToggle.vue'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

// Google sign-ins provide a name and photo; email sign-ins fall back to the part before "@".
const displayName = computed(() => {
  const meta = auth.user?.user_metadata ?? {}
  return (meta.full_name || meta.name || auth.user?.email?.split('@')[0] || 'Account') as string
})
const initial = computed(() => displayName.value.charAt(0).toUpperCase())
const photo = computed(() => auth.user?.user_metadata?.avatar_url as string | undefined)

// Phone/tablet menu; closes whenever the page changes.
const menuOpen = ref(false)
watch(
  () => route.fullPath,
  () => (menuOpen.value = false),
)
const closeOnEscape = (e: KeyboardEvent) => {
  if (e.key === 'Escape') menuOpen.value = false
}
onMounted(() => window.addEventListener('keydown', closeOnEscape))
onBeforeUnmount(() => window.removeEventListener('keydown', closeOnEscape))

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
    <header
      class="sticky top-0 z-20 border-b border-line"
      :class="menuOpen ? 'bg-surface' : 'bg-surface/80 backdrop-blur'"
    >
      <nav class="mx-auto flex max-w-5xl items-center gap-1 px-4 py-3 sm:px-6">
        <RouterLink to="/resume" class="mr-4 flex items-center gap-2.5">
          <AppLogo :size="30" />
          <span class="text-[15px] font-semibold tracking-tight text-fg">Dossier</span>
        </RouterLink>
        <RouterLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          class="hidden rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg md:block"
          active-class="bg-brand-500/10 !text-accent"
        >
          {{ link.label }}
        </RouterLink>
        <div
          class="ml-auto hidden min-w-0 items-center gap-2 pl-2 md:flex"
          :title="auth.user?.email"
        >
          <img
            v-if="photo"
            :src="photo"
            alt=""
            referrerpolicy="no-referrer"
            class="size-8 shrink-0 rounded-full object-cover"
          />
          <span
            v-else
            aria-hidden="true"
            class="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-semibold text-white"
            >{{ initial }}</span
          >
          <span class="hidden max-w-40 truncate text-sm font-medium text-fg-muted lg:block">{{
            displayName
          }}</span>
        </div>
        <ThemeToggle class="ml-auto md:ml-2" />
        <button
          class="btn-ghost btn-sm ml-1 hidden whitespace-nowrap md:inline-flex"
          @click="signOut"
        >
          Sign out
        </button>
        <button
          type="button"
          class="btn-ghost btn-sm ml-1 md:hidden"
          aria-controls="mobile-menu"
          :aria-expanded="menuOpen"
          :aria-label="menuOpen ? 'Close menu' : 'Open menu'"
          @click="menuOpen = !menuOpen"
        >
          <span class="text-lg leading-none">{{ menuOpen ? '✕' : '☰' }}</span>
        </button>
      </nav>

      <div v-if="menuOpen" id="mobile-menu" class="border-t border-line px-4 py-2 md:hidden">
        <RouterLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          class="block rounded-lg px-3 py-2.5 text-sm font-medium text-fg-muted hover:bg-surface-2"
          active-class="bg-brand-500/10 !text-accent"
          @click="menuOpen = false"
        >
          {{ link.label }}
        </RouterLink>
        <div class="mt-2 flex items-center justify-between gap-3 border-t border-line pt-2 pl-3">
          <div class="flex min-w-0 items-center gap-3">
            <img
              v-if="photo"
              :src="photo"
              alt=""
              referrerpolicy="no-referrer"
              class="size-9 shrink-0 rounded-full object-cover"
            />
            <span
              v-else
              aria-hidden="true"
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-semibold text-white"
              >{{ initial }}</span
            >
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-fg">{{ displayName }}</p>
              <p class="truncate text-xs text-fg-subtle">{{ auth.user?.email }}</p>
            </div>
          </div>
          <button class="btn-ghost btn-sm shrink-0" @click="signOut">Sign out</button>
        </div>
      </div>
    </header>
    <!-- Dims the page behind the open phone menu; tapping it closes the menu. -->
    <div
      v-if="menuOpen"
      class="fixed inset-0 z-10 bg-canvas/70 backdrop-blur-[2px] md:hidden"
      aria-hidden="true"
      @click="menuOpen = false"
    />
    <main class="mx-auto max-w-5xl px-4 py-6 break-words sm:px-6 sm:py-8">
      <!-- Keyed by path so a page rebuilds when only its id changes (e.g. one application to another). -->
      <RouterView :key="route.path" />
    </main>
  </div>
</template>
