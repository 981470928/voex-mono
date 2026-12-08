<template>
  <main class="home" :class="{ 'home--mobile': isMobile }">
    <component :is="isMobile ? MobileHome : 'section'" class="home__container">
      <HomeAside v-if="!isMobile" class="home-aside--content" />
      <div ref="content" class="home__content">
        <router-view v-slot="{ Component, route }">
          <Transition name="home__route" mode="out-in">
            <component
              :is="Component"
              :key="
                route.name === 'project'
                  ? `${route.name}:${route.params.projectId || ''}:${route.query.team_key || ''}`
                  : route.name
              "
            />
          </Transition>
        </router-view>
      </div>
    </component>
  </main>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { isMobile } from '@/utils/platform';
import HomeAside from './HomeAside.vue';
import MobileHome from './MobileHome.vue';

const currentRoute = useRoute();
const content = ref<HTMLElement>();
if (isMobile) {
  watch(
    () => currentRoute.fullPath,
    () => {
      if (content.value) content.value.scrollTop = 0;
    }
  );
}
</script>

<style scoped lang="stylus">
.home
  width 100%
  height 100%
  height 100dvh
  overflow hidden
  color var(--color-text-primary)
  background var(--color-bg-panel)

.home__container
  position relative
  display flex
  width 100%
  height 100%

.home__content
  position relative
  flex 1
  min-width 0
  min-height 0
  background var(--color-bg-primary)
  border-inline-start 1px solid var(--color-border-translucent-strong)

.home--mobile
  --mobile-inset: clamp(16px, 5.33vw, 24px)
  .home__container
    flex-direction column
  .home__content
    overflow-y auto
    overscroll-behavior-y contain
    border 0
    :deep(.auth-layout--embedded)
      height auto
      min-height 100%
      overflow visible

@media (max-width: 700px)
  .home:not(.home--mobile)
    .home__container
      flex-direction column
    .home-aside--content
      flex 0 0 auto
      width 100%
      height auto
      max-height 180px
      padding 8px
    .home__content
      border-inline-start 0
      border-block-start 1px solid var(--color-border-translucent-strong)

.home__route-enter-active,
.home__route-leave-active
  transition opacity .16s ease

.home__route-enter-from,
.home__route-leave-to
  opacity 0

.home__route-enter-to,
.home__route-leave-from
  opacity 1

@media (prefers-reduced-motion: reduce)
  .home__route-enter-active,
  .home__route-leave-active
    transition none
</style>

<style lang="stylus">
body:has(.home--mobile) #__vue-devtools-container__
  display none
</style>
