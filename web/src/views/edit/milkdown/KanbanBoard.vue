<template>
  <section ref="root" class="kanban" aria-label="看板" tabindex="-1">
    <header class="kanban__header">
      <strong><SvgIcon name="dashboard" :size="16" /> 看板</strong>
      <button v-if="!readonly" type="button" class="kanban__add" @click="start(null, $event)">
        <SvgIcon name="add" :size="14" /> 添加列
      </button>
    </header>

    <form
      v-if="form && !readonly"
      class="kanban__form"
      @submit.prevent="save"
      @keydown.esc.stop="cancel"
    >
      <label>
        {{ form.lane === null ? '列名' : '卡片内容' }}
        <textarea ref="field" v-model="form.text" rows="2" required @keydown="onFieldKey" />
      </label>
      <div class="kanban__places">
        <label v-if="form.lane !== null"
          >所在列
          <select v-model="form.lane" aria-label="所在列" @change="form.before = ''">
            <option v-if="!realLanes.some((lane) => lane.id === form!.lane)" :value="form.lane">
              未归列
            </option>
            <option v-for="lane in realLanes" :key="lane.id" :value="lane.id">
              {{ lane.text }}
            </option>
          </select>
        </label>
        <label
          >位置
          <select v-model="form.before" aria-label="位置">
            <option value="">末尾</option>
            <option v-for="item in peers" :key="item.id" :value="item.id">
              在「{{ item.text }}」前
            </option>
          </select>
        </label>
      </div>
      <div class="kanban__actions">
        <button type="submit" class="kanban__save" :disabled="!form.text.trim()">保存</button>
        <button type="button" @click="cancel">取消</button>
        <button
          v-if="form.id"
          type="button"
          class="kanban__delete"
          :disabled="occupied"
          :title="occupied ? '请先移走列中的卡片' : undefined"
          @click="remove"
        >
          {{ confirming ? '确认删除' : form.lane === null ? '删除列' : '删除卡片' }}
        </button>
      </div>
      <span v-if="occupied" class="kanban__hint">移走列中的卡片后可删除此列。</span>
    </form>
    <div v-if="error" class="kanban__error" role="alert">{{ error }}</div>

    <div class="kanban__lanes">
      <section
        v-for="lane in lanes"
        :key="lane.id"
        class="kanban__lane"
        :class="{ 'kanban__lane--target': target === lane.id }"
        :aria-label="lane.text"
        @dragover="over($event, lane.id)"
        @dragleave="leave($event)"
        @drop="drop($event, lane.id)"
      >
        <header class="kanban__lane-header">
          <button
            v-if="!readonly && lane.id"
            type="button"
            class="kanban__lane-title"
            :aria-label="'编辑列：' + lane.text"
            @click="start(null, $event, lane.id)"
          >
            {{ lane.text }}
          </button>
          <strong v-else class="kanban__lane-title">{{ lane.text }}</strong>
          <span class="kanban__count" :aria-label="lane.cards.length + ' 张卡片'">{{
            lane.cards.length
          }}</span>
        </header>
        <ul class="kanban__cards">
          <li
            v-for="card in lane.cards"
            :key="card.id"
            class="kanban__card"
            :class="{
              'kanban__card--before': beforeCard === card.id,
              'kanban__card--dragging': dragging === card.id,
            }"
            @dragover="over($event, lane.id, card.id)"
            @drop="drop($event, lane.id, card.id)"
          >
            <button
              v-if="!readonly"
              type="button"
              draggable="true"
              class="kanban__card-text"
              :aria-label="'编辑卡片：' + card.text"
              @dragstart.stop="beginDrag($event, card.id)"
              @dragend="clearDrag"
              @click="start(card.lane, $event, card.id)"
            >
              {{ card.text }}
            </button>
            <span v-else class="kanban__card-text">{{ card.text }}</span>
          </li>
        </ul>
        <button
          v-if="!readonly && lane.id"
          type="button"
          class="kanban__add"
          :aria-label="'在「' + lane.text + '」添加卡片'"
          @click="start(lane.id, $event)"
        >
          <SvgIcon name="add" :size="14" /> 添加卡片
        </button>
      </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import SvgIcon from '@/components/SvgIcon.vue';
import { boardLanes, compareEntries, type KanbanEntry } from '@voex/editor-schema/kanban';
import type { BoardEdit } from './kanban';

const props = defineProps<{
  entries: KanbanEntry[];
  readonly: boolean;
  apply: (edit: BoardEdit) => string | null;
}>();
const lanes = computed(() => boardLanes(props.entries));
const realLanes = computed(() => lanes.value.filter((lane) => lane.id));
const form = ref<
  (BoardEdit & { before: string; initialLane: string | null; initialBefore: string }) | null
>(null);
const occupied = computed(
  () =>
    !!form.value?.id &&
    form.value.lane === null &&
    props.entries.some((row) => row.lane === form.value?.id)
);
const peers = computed(() =>
  !form.value
    ? []
    : props.entries
        .filter((row) => row.lane === form.value!.lane && row.id !== form.value!.id)
        .sort(compareEntries)
);
const root = ref<HTMLElement>(),
  field = ref<HTMLTextAreaElement>();
const error = ref(''),
  confirming = ref(false);
const dragging = ref(''),
  target = ref<string | null>(null),
  beforeCard = ref('');
let opener: HTMLElement | null = null;

function start(lane: string | null, event: Event, id?: string) {
  if (props.readonly) return;
  const row = props.entries.find((item) => item.id === id);
  const siblings = props.entries.filter((item) => item.lane === lane).sort(compareEntries);
  const before = row
    ? (siblings[siblings.findIndex((item) => item.id === row.id) + 1]?.id ?? '')
    : '';
  opener = event.currentTarget as HTMLElement;
  error.value = '';
  confirming.value = false;
  form.value = {
    id,
    lane,
    text: row?.text ?? '',
    original: row?.text,
    before,
    initialLane: lane,
    initialBefore: before,
  };
  void nextTick(() => field.value?.focus());
}
function cancel() {
  form.value = null;
  error.value = '';
  confirming.value = false;
  void nextTick(() => (opener?.isConnected ? opener : root.value)?.focus());
}
function save() {
  const value = form.value;
  if (!value || props.readonly || !value.text.trim()) return;
  const reposition =
    !value.id || value.initialLane !== value.lane || value.initialBefore !== value.before;
  error.value = props.apply({ ...value, before: reposition ? value.before : undefined }) ?? '';
  if (!error.value) cancel();
}
function remove() {
  if (!form.value || props.readonly || occupied.value) return;
  if (!confirming.value) {
    confirming.value = true;
    return;
  }
  error.value = props.apply({ ...form.value, remove: true }) ?? '';
  if (!error.value) cancel();
}
function onFieldKey(event: KeyboardEvent) {
  if (event.isComposing || event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  save();
}
function beginDrag(event: DragEvent, id: string) {
  if (props.readonly || !event.dataTransfer) return;
  dragging.value = id;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-voex-kanban-card', id);
}
function over(event: DragEvent, lane: string, before = '') {
  if (props.readonly || !dragging.value || !lane) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  target.value = lane;
  beforeCard.value = before;
}
function leave(event: DragEvent) {
  if (
    event.relatedTarget instanceof Node &&
    (event.currentTarget as HTMLElement).contains(event.relatedTarget)
  )
    return;
  target.value = null;
  beforeCard.value = '';
}
function clearDrag() {
  dragging.value = '';
  target.value = null;
  beforeCard.value = '';
}
function drop(event: DragEvent, lane: string, before = '') {
  if (!dragging.value || !lane || props.readonly) return;
  event.preventDefault();
  event.stopPropagation();
  const row = props.entries.find((item) => item.id === dragging.value);
  clearDrag();
  if (row && row.id !== before)
    error.value = props.apply({ id: row.id, lane, before, text: row.text }) ?? '';
}
watch(
  () => props.readonly,
  (value) => {
    if (value) {
      form.value = null;
      error.value = '';
      clearDrag();
    }
  }
);
</script>

<style lang="stylus" src="./kanban.styl"></style>
