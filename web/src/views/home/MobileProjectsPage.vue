<template>
  <section class="mobile-projects" aria-labelledby="mobile-projects-title">
    <h1 id="mobile-projects-title">项目</h1>
    <p v-if="loading" class="mobile-projects__status" role="status">正在加载项目…</p>
    <div v-else-if="error" class="mobile-projects__status" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="mobile-projects__retry" @click="load">重新加载</button>
    </div>
    <p v-else-if="!projects.length" class="mobile-projects__status">当前空间没有可查看的项目。</p>
    <ul v-else class="mobile-projects__list" aria-label="当前空间的项目">
      <li v-for="project in projects" :key="project.project_key">
        <RouterLink
          :to="desktopLocation(project.project_key, undefined, project.team_key)"
          class="mobile-projects__link"
        >
          <span class="mobile-projects__icon"><SvgIcon name="project" :size="23" /></span>
          <span class="mobile-projects__info">
            <strong class="mobile-projects__name">{{ project.name }}</strong>
            <span
              v-if="project.updated_at || !project.permissions.write"
              class="mobile-projects__meta"
            >
              <span v-if="!project.permissions.write">只读</span>
              <time v-if="project.updated_at" :datetime="project.updated_at">
                更新于 {{ formatTime(project.updated_at) }}
              </time>
            </span>
          </span>
          <SvgIcon class="mobile-projects__chevron" name="chevron-right" :size="15" />
        </RouterLink>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import SvgIcon from '@/components/SvgIcon.vue';
import { queryProjects, type ProjectInfo } from '@/service/api/workspace-api';
import { authUser } from '@/service/auth-session';
import { useTeamStore } from '@/stores/team';
import { errorMessage } from '@/utils/error';
import { desktopLocation, formatTime } from '@/utils/workspace';

const route = useRoute();
const teams = useTeamStore();
const projects = ref<ProjectInfo[]>([]);
const loading = ref(true);
const error = ref('');
let request: AbortController | undefined;

async function load() {
  request?.abort();
  request = new AbortController();
  const { signal } = request;
  loading.value = true;
  projects.value = [];
  error.value = '';
  try {
    await teams.ensure();
    if (signal.aborted) return;
    const team = teams.resolve(
      typeof route.query.team_key === 'string' ? route.query.team_key : undefined
    );
    if (!team) throw new Error('找不到当前空间，请从顶部切换空间。');
    const result = await queryProjects(signal, team.team_key);
    if (!signal.aborted) projects.value = result;
  } catch (cause) {
    if (!signal.aborted) error.value = errorMessage(cause, '项目加载失败');
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}

watch([() => route.query.team_key, () => teams.projectRevision, () => authUser.value?.id], load, {
  immediate: true,
});
onMounted(() => {
  document.title = '项目 · Voex';
});
onBeforeUnmount(() => request?.abort());
</script>

<style scoped lang="stylus">
.mobile-projects
  padding 16px var(--mobile-inset) 24px
  h1
    margin 0 0 20px
    color var(--color-text-primary)
    font-size 32px
    font-weight 680
    line-height 1.2
    letter-spacing -.025em

  &__list
    margin 0
    padding 0
    list-style none
    li + li
      border-block-start 1px solid var(--color-border-translucent)

  &__link
    display flex
    align-items center
    gap 12px
    min-height 76px
    color var(--color-text-primary)
    text-decoration none
    &:active
      background var(--color-bg-translucent)
    &:focus-visible
      outline 2px solid var(--color-accent)
      outline-offset -2px
      border-radius var(--border-radius-item-m)

  &__icon
    display grid
    flex-shrink 0
    place-items center
    width 44px
    height 44px
    border-radius 12px
    background var(--color-accent-tint)
    color var(--color-link-primary)

  &__info
    display grid
    flex 1
    min-width 0
    gap 4px

  &__name
    overflow hidden
    font-size 16px
    font-weight 600
    line-height 22px
    text-overflow ellipsis
    white-space nowrap

  &__meta
    display flex
    flex-wrap wrap
    gap 6px
    color var(--color-text-tertiary)
    font-size 12px
    line-height 18px

  &__chevron
    color var(--color-text-quaternary)

  &__status
    margin 32px 0
    color var(--color-text-tertiary)
    font-size 14px
    line-height 22px
    overflow-wrap anywhere

  &__retry
    min-height 44px
    color var(--color-link-primary)
    font inherit
    font-weight 600
</style>
