<template>
  <UCard variant="subtle" :ui="{ root: 'w-full', body: 'flex flex-col gap-1' }">
    <div class="flex items-center gap-2 text-sm text-text-muted">
      <UIcon :name="icon" class="size-4" />
      {{ label }}
    </div>
    <p class="text-2xl font-bold break-words">{{ value }}</p>
    <p
      v-if="delta !== undefined"
      class="text-xs"
      :class="delta > 0 ? 'text-success' : delta < 0 ? 'text-error' : 'text-text-muted'"
    >
      {{ deltaText }} vs last round
    </p>
  </UCard>
</template>

<script setup lang="ts">
const props = defineProps<{
  label: string;
  value: string | number;
  icon: string;
  delta?: number;
  formatDelta?: (value: number) => string;
}>();

const deltaText = computed(() =>
  (props.formatDelta ?? formatSigned)(props.delta ?? 0),
);
</script>
