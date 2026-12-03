<template>
  <p v-if="!items.length" class="px-2 text-center text-sm text-text-muted">
    Nothing to report yet. News appears when the first round is over.
  </p>
  <ul v-else class="flex flex-col gap-2">
    <li
      v-for="item in items"
      :key="item.id"
      class="flex gap-2 rounded-xl bg-elevated/50 p-2 text-sm"
    >
      <UIcon
        :name="item.icon"
        class="mt-0.5 size-4 shrink-0"
        :class="toneClass[item.tone]"
      />
      <div class="min-w-0">
        <p class="text-xs text-text-muted">Round {{ item.round }}</p>
        <p class="break-words">{{ item.text }}</p>
      </div>
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { NewsItem, NewsTone } from "~/utils/gameStats";

defineProps<{ items: NewsItem[] }>();

const toneClass: Record<NewsTone, string> = {
  neutral: "text-primary",
  success: "text-success",
  warning: "text-warning",
  error: "text-error",
};
</script>
