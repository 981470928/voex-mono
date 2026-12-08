<template>
  <section class="mobile-home">
    <header class="mobile-home__header">
      <label class="mobile-home__space" :title="currentTeam?.name">
        <img :src="logo" alt="Voex" width="28" height="28" />
        <span class="mobile-home__space-name" aria-hidden="true">{{ spaceName }}</span>
        <SvgIcon name="chevron-down" :size="12" />
        <select
          aria-label="当前空间"
          :value="currentTeam?.team_key ?? ''"
          :disabled="teams.loading || !teams.teams.length"
          @change="switchTeam"
        >
          <option v-if="!currentTeam" value="" disabled>{{ spaceName }}</option>
          <option v-for="team in teams.teams" :key="team.team_key" :value="team.team_key">
            {{ team.name }}{{ team.kind === 'personal' ? ' · 个人空间' : '' }}
          </option>
        </select>
      </label>
      <RouterLink
        class="mobile-home__profile"
        :to="{ name: 'profile', query: teamQuery }"
        aria-label="个人设置"
        title="个人设置"
      >
        <span class="mobile-home__avatar">
          <img
            v-if="authUser?.avator && failedAvatar !== authUser.avator"
            :src="authUser.avator"
            alt=""
            @error="failedAvatar = authUser?.avator ?? ''"
          />
          <template v-else>{{ initial }}</template>
        </span>
      </RouterLink>
    </header>
    <p v-if="teams.error" class="mobile-home__error" role="alert">
      {{ teams.error }}
      <button type="button" @click="loadTeams">重试</button>
    </p>
    <slot />
    <nav class="mobile-home__tabs" aria-label="工作台导航">
      <RouterLink
        v-for="tab in tabs"
        :key="tab.route"
        v-slot="{ href, navigate }"
        :to="{ name: tab.route, query: teamQuery }"
        custom
      >
        <a
          class="mobile-home__tab"
          :href="href"
          :aria-current="activeTab === tab.route ? 'page' : undefined"
          @click="navigate"
        >
          <span class="mobile-home__tab-icon"><SvgIcon :name="tab.icon" :size="21" /></span>
          {{ tab.label }}
        </a>
      </RouterLink>
    </nav>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import SvgIcon from '@/components/SvgIcon.vue';
import logo from '@/assets/image/voex-icon-color-128.png';
import { authUser } from '@/service/auth-session';
import { useTeamStore } from '@/stores/team';

const route = useRoute();
const router = useRouter();
const teams = useTeamStore();
const tabs = [
  { route: 'recent', label: '最近', icon: 'clock-outline' },
  { route: 'mobile-projects', label: '项目', icon: 'folder' },
  { route: 'search', label: '搜索', icon: 'search' },
];
const activeTab = computed(() => (route.name === 'project' ? 'mobile-projects' : route.name));
const currentTeam = computed(() =>
  teams.resolve(typeof route.query.team_key === 'string' ? route.query.team_key : undefined)
);
const teamQuery = computed(() => ({ team_key: currentTeam.value?.team_key }));
const spaceName = computed(() => {
  const team = currentTeam.value;
  if (!team) return teams.loading ? '正在加载空间…' : '选择空间';
  return team.team_key === teams.personalTeam?.team_key ? '个人空间' : team.name;
});
const failedAvatar = ref('');
const initial = computed(() => Array.from(authUser.value?.name.trim() || '我')[0]?.toUpperCase());

async function loadTeams() {
  try {
    await teams.ensure();
  } catch {
    // The team store exposes the error and allows retrying from the header.
  }
}

async function switchTeam(event: Event) {
  const input = event.currentTarget as HTMLSelectElement;
  await router.push({
    name: activeTab.value ?? 'recent',
    query: { team_key: input.value },
  });
  input.value = currentTeam.value?.team_key ?? '';
}

watch(() => authUser.value?.id, loadTeams, { immediate: true });
</script>

<style scoped lang="stylus">
.mobile-home
  &__header
    flex-shrink 0
    display flex
    align-items center
    justify-content space-between
    gap 12px
    min-height calc(58px + env(safe-area-inset-top))
    padding 4px var(--mobile-inset)
    padding-top calc(4px + env(safe-area-inset-top))
    background var(--color-bg-primary)

  &__space
    position relative
    display inline-flex
    align-items center
    gap 9px
    min-width 0
    min-height 44px
    border-radius var(--border-radius-item-s)
    color var(--color-text-tertiary)
    img
      flex-shrink 0
      object-fit contain
    select
      position absolute
      inset 0
      width 100%
      height 100%
      opacity 0
      font-size 16px
      cursor pointer
    &:focus-within
      outline 2px solid var(--color-accent)
      outline-offset 2px

  &__space-name
    overflow hidden
    color var(--color-text-primary)
    font-size 15px
    font-weight 650
    line-height 22px
    text-overflow ellipsis
    white-space nowrap

  &__profile
    display grid
    flex-shrink 0
    place-items center
    width 44px
    height 44px
    margin-inline-end -6px
    border-radius 50%
    text-decoration none
    &[aria-current=page] .mobile-home__avatar
      outline 2px solid var(--color-accent)
      outline-offset 2px

  &__avatar
    display grid
    place-items center
    width 32px
    height 32px
    overflow hidden
    border-radius 50%
    background var(--color-accent-tint)
    color var(--color-link-primary)
    font-size 14px
    font-weight 650
    img
      width 100%
      height 100%
      object-fit cover

  &__tabs
    flex-shrink 0
    display grid
    grid-template-columns repeat(3, minmax(0, 1fr))
    min-height calc(64px + env(safe-area-inset-bottom))
    padding 4px var(--mobile-inset)
    padding-bottom calc(4px + env(safe-area-inset-bottom))
    border-block-start 1px solid var(--color-border-translucent-strong)
    background var(--color-bg-primary)

  &__tab
    display flex
    flex-direction column
    align-items center
    justify-content center
    gap 2px
    min-height 44px
    border-radius var(--border-radius-item-m)
    color var(--color-text-tertiary)
    font-size 11px
    font-weight 550
    line-height 16px
    text-decoration none
    &[aria-current=page]
      color var(--color-link-primary)
      font-weight 650
      .mobile-home__tab-icon
        background var(--color-accent-tint)

  &__tab-icon
    display grid
    place-items center
    width 48px
    height 27px
    border-radius 14px

  &__profile:focus-visible, &__tab:focus-visible
    outline 2px solid var(--color-accent)
    outline-offset -2px

  &__error
    margin 0
    padding 0 var(--mobile-inset)
    color var(--color-text-secondary)
    font-size 13px
    button
      min-height 44px
      padding 0 8px
      color var(--color-link-primary)

@media (orientation: landscape) and (max-height: 500px)
  .mobile-home__header
    min-height calc(48px + env(safe-area-inset-top))
    padding-top calc(2px + env(safe-area-inset-top))
    padding-bottom 2px

  .mobile-home__tabs
    min-height calc(48px + env(safe-area-inset-bottom))
    padding-top 1px
    padding-bottom calc(1px + env(safe-area-inset-bottom))

  .mobile-home__tab
    flex-direction row
    gap 4px
</style>
