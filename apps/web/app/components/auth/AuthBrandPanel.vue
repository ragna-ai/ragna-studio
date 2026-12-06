<template>
  <div class="hidden p-shell lg:block">
    <aside
      class="relative h-full overflow-hidden rounded-lg bg-brand-ink text-brand-ink-fg"
    >
      <span class="absolute top-12 left-12 text-lg font-semibold">
        RAGNA Studio
      </span>

      <div class="absolute inset-x-0 top-1/2 -translate-y-1/2">
        <div class="px-12">
          <h2 class="font-display text-poster font-semibold">
            {{ $t('auth.login.panelTitleLine1') }}<br />
            {{ $t('auth.login.panelTitleLine2') }}
          </h2>
          <p class="mt-4 text-body-lg text-brand-ink-muted">
            {{ $t('auth.login.panelText') }}
          </p>
        </div>
        <img
          src="/auth/sea-band@1x.jpg"
          srcset="/auth/sea-band@1x.jpg 1x, /auth/sea-band@2x.jpg 2x"
          alt=""
          class="absolute top-full mt-16 h-40 w-full object-cover"
        />
      </div>
    </aside>
  </div>
</template>
