<template>
  <VoexModal
    :model-value="!!review"
    title="审阅 AI 修改"
    :width="1100"
    :busy="applying"
    :mask-closable="false"
    @update:model-value="!$event && emit('close')"
  >
    <div v-if="review && change" class="ai-review">
      <div class="ai-review__summary">
        <span aria-live="polite">{{ progress }}</span>
        <div v-if="!historical && remaining" class="ai-review__actions">
          <button class="ai-button" :disabled="locked" @click="decideRemaining(true)">
            接受全部待审
          </button>
          <button class="ai-button" :disabled="locked" @click="decideRemaining(false)">
            拒绝全部待审
          </button>
        </div>
      </div>
      <label class="ai-field" for="ai-review-file"
        >文件
        <select id="ai-review-file" v-model.number="selected" :disabled="applying">
          <option v-for="(item, index) in review.changes" :key="item.file_key" :value="index">
            {{ item.kind === 'create' ? '新建 · ' : '' }}{{ item.after_name }}
          </option>
        </select>
      </label>
      <div class="ai-review__controls">
        <strong>{{ preview ? '已接受修改的文档对比' : '逐处审阅' }}</strong>
        <button
          type="button"
          class="ai-button"
          :disabled="applying"
          :aria-pressed="preview"
          @click="switchView"
        >
          {{ preview ? '返回修改列表' : '预览已接受修改' }}
        </button>
      </div>
      <p v-if="!preview && !rows.length" class="ai-review__empty">此文件没有修改。</p>
      <ol v-if="!preview && rows.length" class="ai-review__parts" aria-label="当前文件的修改">
        <li v-for="row in rows" :key="row.id" class="ai-review__part">
          <div class="ai-review__controls">
            <strong>{{ row.label }}</strong>
            <span v-if="historical">{{ decisions[row.id] ? '已接受' : '已拒绝' }}</span>
            <div v-else class="ai-review__actions" role="group" :aria-label="row.label">
              <button
                type="button"
                class="ai-button"
                :disabled="locked"
                :aria-pressed="decisions[row.id] === true"
                @click="decide(row.id, true)"
              >
                {{ decisions[row.id] === true ? '已接受' : '接受' }}
              </button>
              <button
                type="button"
                class="ai-button"
                :disabled="locked"
                :aria-pressed="decisions[row.id] === false"
                @click="decide(row.id, false)"
              >
                {{ decisions[row.id] === false ? '已拒绝' : '拒绝' }}
              </button>
            </div>
          </div>
          <div v-if="row.before" class="ai-review__excerpt">
            <span class="ai-review__removed">原文</span>
            <div>
              {{ row.prefix }}<del>{{ readable(row.before) }}</del
              >{{ row.suffix }}
            </div>
          </div>
          <div v-if="row.after" class="ai-review__excerpt">
            <span class="ai-review__added">建议</span>
            <div>
              {{ row.prefix }}<ins>{{ readable(row.after) }}</ins
              >{{ row.suffix }}
            </div>
          </div>
        </li>
      </ol>
      <template v-if="preview">
        <p v-if="!effective" class="ai-review__empty">此文件没有已接受的修改。</p>
        <template v-else>
          <p
            v-if="effective.kind === 'update' && effective.before_name !== effective.after_name"
            class="ai-review__rename"
          >
            文件名将从「{{ effective.before_name }}」改为「{{ effective.after_name }}」
          </p>
          <p v-if="effective.kind === 'create'" class="ai-review__rename">
            将新建「{{ effective.after_name }}」
          </p>
          <p v-if="previewError" class="ai-review__error" role="alert">
            {{ previewError }}
            <button class="ai-button" @click="resetPreview">重新加载</button>
          </p>
          <p v-else-if="!previewReady" class="ai-review__status" role="status">正在加载文档对比…</p>
          <div
            class="ai-review__document"
            :class="{ 'ai-review__document--loading': !previewReady }"
            :aria-busy="!previewReady && !previewError"
            tabindex="0"
            aria-label="已接受修改的文档对比"
          >
            <MilkdownProvider :key="previewKey">
              <MilkdownEditor
                :default-value="effective.before_content"
                :diff-after="effective.after_content"
                readonly
                :show-toolbar="false"
                :show-outline="false"
                :show-minimap="false"
                :code-mirror-enabled="false"
                :allow-attachments="false"
                @diff-ready="previewReady = true"
                @load-error="previewError = $event"
              />
            </MilkdownProvider>
          </div>
        </template>
      </template>
    </div>
    <template #footer>
      <div class="ai-actions">
        <button class="ai-button" :disabled="applying" @click="emit('close')">关闭</button>
        <button
          v-if="!historical"
          class="ai-button ai-button--primary"
          :disabled="locked || !!remaining"
          :aria-busy="applying"
          @click="apply"
        >
          {{ saveLabel }}
        </button>
      </div>
    </template>
  </VoexModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { MilkdownProvider } from '@milkdown/vue';
import VoexModal from '@/plugins/voex-modal/VoexModal.vue';
import MilkdownEditor from '@/views/edit/milkdown/MilkdownEditor.vue';
import type {
  DocumentChange,
  ReviewDecisions,
  ReviewDetail,
  ReviewPart,
  ReviewSnapshot,
} from '@/agent/types';
import './ai.styl';

const props = defineProps<{
  review: ReviewDetail | null;
  applying: boolean;
  canApply: boolean;
  initialDecisions?: ReviewDecisions;
}>();
const emit = defineEmits<{
  close: [];
  apply: [snapshot: ReviewSnapshot];
  decide: [id: string, decisions: ReviewDecisions];
}>();
const selected = ref(0);
const decisions = ref<ReviewDecisions>({});
const preview = ref(false);
const previewReady = ref(false);
const previewError = ref('');
const attempt = ref(0);
const historical = computed(() => props.review?.status === 'applied');
const locked = computed(() => props.applying || !props.canApply || historical.value);
const change = computed(() => props.review?.changes[selected.value]);
const allIds = computed(
  () => props.review?.parts.flatMap((file) => file.flatMap((p) => (p.id ? [p.id] : []))) ?? []
);
const acceptedIds = computed(() => allIds.value.filter((id) => decisions.value[id] === true));
const remaining = computed(
  () => allIds.value.filter((id) => decisions.value[id] === undefined).length
);
const saveLabel = computed(() => {
  if (props.applying) return '正在保存…';
  if (!allIds.value.length) return '完成审阅';
  return remaining.value || acceptedIds.value.length ? '保存已接受的修改' : '确认全部拒绝';
});
const progress = computed(() => {
  const accepted = acceptedIds.value.length;
  return `共 ${allIds.value.length} 处 · 已接受 ${accepted} · 已拒绝 ${allIds.value.length - accepted - remaining.value} · 待审 ${remaining.value}`;
});
const rows = computed(() => {
  const parts = props.review?.parts[selected.value] ?? [];
  return parts.flatMap((part, i) => {
    if (!part.id) return [];
    const label =
      part.kind === 'rename'
        ? '重命名文件'
        : part.kind === 'create'
          ? '新建空白文件'
          : `第 ${part.line} 行 · ${part.before ? (part.after ? '替换' : '删除') : '新增'}`;
    const prefix = parts[i - 1]?.text?.split('\n').at(-1)?.slice(-36) ?? '';
    const suffix = parts[i + 1]?.text?.split('\n')[0]?.slice(0, 36) ?? '';
    return [
      {
        ...part,
        id: part.id,
        label,
        prefix: part.kind === 'text' ? prefix : '',
        suffix: part.kind === 'text' ? suffix : '',
      },
    ];
  });
});
const effective = computed(() => effectiveChange(selected.value));
const previewKey = computed(() => `${props.review?.id}:${selected.value}:${attempt.value}`);

function effectiveChange(index: number): DocumentChange | null {
  const file = props.review?.changes[index];
  const parts = props.review?.parts[index];
  if (!file || !parts?.some((p) => p.id && decisions.value[p.id])) return null;
  const take = (part: ReviewPart) => !!part.id && decisions.value[part.id] === true;
  const rename = parts.find((p) => p.kind === 'rename');
  return {
    ...file,
    after_name: rename && !take(rename) ? file.before_name : file.after_name,
    after_content: parts
      .map((p) => (p.kind === 'text' ? (take(p) ? p.after : p.before) : p.text))
      .join(''),
  };
}
function readable(value: string) {
  if (value.trim()) return value;
  return value.replace(/\r?\n/g, '↵').replace(/\t/g, '⇥').replace(/ /g, '␠');
}
function update(next: ReviewDecisions) {
  if (!props.review || locked.value) return;
  decisions.value = next;
  emit('decide', props.review.id, next);
}
function decide(id: string, accepted: boolean) {
  update({ ...decisions.value, [id]: accepted });
}
function decideRemaining(accepted: boolean) {
  const next = { ...decisions.value };
  for (const id of allIds.value) if (next[id] === undefined) next[id] = accepted;
  update(next);
  if (preview.value) resetPreview();
}
function apply() {
  const review = props.review;
  if (!review || remaining.value || locked.value) return;
  const changes = review.changes.flatMap((_, i) => effectiveChange(i) ?? []);
  emit('apply', {
    id: review.id,
    status: review.status,
    createdAt: review.createdAt,
    fileCount: changes.length,
    changes,
    accepted: acceptedIds.value,
  });
}
function resetPreview() {
  previewReady.value = false;
  previewError.value = '';
  attempt.value++;
}
function switchView() {
  preview.value = !preview.value;
  resetPreview();
}
watch(selected, resetPreview);
watch(
  () => props.review?.id,
  () => {
    selected.value = 0;
    preview.value = false;
    resetPreview();
    const review = props.review;
    if (review?.status === 'applied') {
      const accepted = new Set(review.accepted ?? allIds.value);
      decisions.value = Object.fromEntries(allIds.value.map((id) => [id, accepted.has(id)]));
    } else decisions.value = { ...props.initialDecisions };
  },
  { immediate: true }
);
</script>

<style lang="stylus">
.ai-review
  display flex
  flex-direction column
  gap 14px
  color var(--color-text-primary)
  &__summary, &__controls
    display flex
    align-items center
    justify-content space-between
    flex-wrap wrap
    gap 8px 16px
    font-size 12px
    color var(--color-text-secondary)
  &__added
    color var(--color-green)
  &__removed
    color var(--color-red)
  &__rename
    margin 0
    font-size 13px
  &__document
    min-height 180px
    max-height 52vh
    overflow auto
    border 1px solid var(--color-border-secondary)
    border-radius 6px
    &--loading .milkdown-editor
      visibility hidden
    .milkdown-editor
      min-height 0
      max-width none
      background transparent
    .milkdown-editor__content
      min-height 180px
      max-width none
      padding 16px 20px 24px
  &__error
    display flex
    align-items center
    justify-content space-between
    gap 12px
    margin 0
    color var(--color-red)
    font-size 13px
  &__note, &__empty, &__status
    margin 0
    color var(--color-text-tertiary)
    font-size 12px
    line-height 1.6
  &__actions
    display flex
    flex-wrap wrap
    gap 6px
  &__parts
    list-style none
    padding 0
    margin 0
    max-height 49vh
    overflow auto
    border 1px solid var(--color-border-secondary)
    border-radius 6px
  &__part
    padding 10px 14px
    & + &
      border-top 1px solid var(--color-border-secondary)
    button[aria-pressed='true']
      color var(--color-accent)
      border-color currentColor
      font-weight 600
  &__excerpt
    display grid
    grid-template-columns auto minmax(0, 1fr)
    align-items baseline
    gap 10px
    margin-top 6px
    font-size 13px
    > div
      white-space pre-wrap
      overflow-wrap anywhere
      max-height 12em
      overflow auto
    del
      background unquote('color-mix(in srgb, var(--color-red) 12%, transparent)')
    ins
      background unquote('color-mix(in srgb, var(--color-green) 12%, transparent)')
</style>
