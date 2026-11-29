<template>
  <span class="inbox-message">
    <template v-for="(part, index) in parts" :key="index">
      <template v-if="!part.entity">{{ part.text }}</template>
      <VoexTooltip v-else-if="isProfile(part.entity)" position="top">
        <RouterLink
          v-if="part.to"
          :to="part.to"
          :class="entityClass(part.entity)"
          @click="emit('follow')"
          >{{ part.text }}</RouterLink
        >
        <span
          v-else
          tabindex="0"
          :class="entityClass(part.entity)"
          :aria-label="part.text + '，查看基本信息'"
        >
          {{ part.text }}
        </span>
        <template #content>
          <span class="inbox-message__card">
            <img
              v-if="
                part.entity.kind === 'user' && part.entity.avatar && !failed.has(part.entity.avatar)
              "
              :src="part.entity.avatar"
              alt=""
              referrerpolicy="no-referrer"
              @error="hideAvatar(part.entity.avatar)"
            />
            <span v-else class="inbox-message__initial" aria-hidden="true">{{
              part.text.slice(0, 1)
            }}</span>
            <span
              ><strong>{{ part.text }}</strong
              ><small
                >{{ kindNames[part.entity.kind]
                }}<template v-if="part.entity.detail"> · {{ part.entity.detail }}</template></small
              ></span
            >
          </span>
        </template>
      </VoexTooltip>
      <RouterLink
        v-else-if="part.to"
        class="inbox-message__link"
        :to="part.to"
        @click="emit('follow')"
        >{{ part.text }}</RouterLink
      >
      <template v-else>{{ part.text }}</template>
    </template>
  </span>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import { VoexTooltip } from '@/plugins/tooltip';
import type { InboxNotice, NoticeEntity } from '@/service/api/inbox-api';
const props = defineProps<{ notice: InboxNotice }>();
const emit = defineEmits<{ follow: [] }>();
const failed = ref(new Set<string>());
const kindNames = { user: '成员', team: '团队', project: '项目', text: '', link: '' };
function hideAvatar(url: string) {
  failed.value.add(url);
}
function isProfile(entity: NoticeEntity) {
  return ['user', 'team', 'project'].includes(entity.kind);
}
function entityClass(entity: NoticeEntity) {
  return ['inbox-message__entity', 'inbox-message__entity--' + entity.kind];
}
function destination(entity: NoticeEntity): RouteLocationRaw | undefined {
  switch (entity.target) {
    case 'teams':
      return {
        name: 'teams',
        query: {
          team_key: entity.team_key,
          tab: entity.tab === 'requests' ? 'requests' : undefined,
        },
      };
    case 'recent':
      return { name: 'recent' };
    case 'inbox':
      return { name: 'inbox' };
    case 'project':
      if (entity.project_key)
        return {
          name: 'project',
          params: { projectId: entity.project_key },
          query: { team_key: entity.team_key },
        };
      break;
    case 'document':
      if (entity.file_key)
        return {
          name: 'edit',
          params: { file_key: entity.file_key },
          query: { comment: entity.comment_id },
        };
      break;
  }
}
interface Part {
  text: string;
  entity?: NoticeEntity;
  to?: RouteLocationRaw;
}
const parts = computed(() => {
  const { template, entities } = props.notice;
  const result: Part[] = [];
  let start = 0;
  for (const match of template.matchAll(/\{\{([a-z][a-z0-9_]*)\}\}/g)) {
    if (match.index > start) result.push({ text: template.slice(start, match.index) });
    const entity = Object.hasOwn(entities, match[1]!) ? entities[match[1]!] : undefined;
    result.push(
      entity ? { text: entity.label, entity, to: destination(entity) } : { text: match[0] }
    );
    start = match.index + match[0].length;
  }
  if (start < template.length) result.push({ text: template.slice(start) });
  return result;
});
</script>

<style scoped lang="stylus">
.inbox-message
  overflow-wrap anywhere
  line-height 1.9
  &__entity, &__link
    font inherit
    border 0
    background transparent
    padding 0 2px
    line-height inherit
    cursor pointer
    border-radius 3px
  &__entity--user
    color var(--color-text-primary)
    font-weight 650
    text-decoration underline dotted
    text-underline-offset 3px
  &__entity--team, &__entity--project
    padding 0 5px
    background var(--color-bg-quaternary)
    color var(--color-text-primary)
    font-weight 600
  &__entity--project
    border-inline-start 2px solid var(--color-accent)
  &__link
    color var(--color-link-primary)
    text-decoration underline
    text-underline-offset 3px
  &__card
    display flex
    align-items center
    gap 10px
    padding 3px
    overflow-wrap anywhere
    img, .inbox-message__initial
      width 32px
      height 32px
      flex none
      border-radius 50%
      object-fit cover
    strong, small
      display block
  &__initial
    display grid
    place-items center
    border 1px solid currentColor
</style>
