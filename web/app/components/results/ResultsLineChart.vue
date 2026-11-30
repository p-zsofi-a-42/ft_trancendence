<template>
  <UCard class="w-full">
    <template #header>
      <div class="flex items-center justify-between gap-4">
        <h3 class="font-semibold">{{ title }}</h3>
        <slot name="actions" />
      </div>
    </template>
    <LineChart
      :data="data"
      :categories="categories"
      x-axis="round"
      :height="height"
      :y-formatter="yFormatter"
      :curveType="'linear'" 
      />
  </UCard>
</template>

<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    title: string;
    labels: string[];
    series: { name: string; color: string; values: number[] }[];
    yFormatter?: (value: number) => string;
    height?: number;
  }>(),
  {
    yFormatter: (value: number) => value.toLocaleString(),
    height: 400,
  },
);

const seriesKey = (index: number) => `company${index}`;

const data = computed(() =>
  props.labels.map((label, roundIndex) => {
    const row: Record<string, string | number> = { round: label };
    props.series.forEach((s, index) => {
      row[seriesKey(index)] = s.values[roundIndex] ?? 0;
    });
    return row;
  }),
);

// Different dash patterns keep overlapping lines visible
const DASH_PATTERNS = [undefined, "6 4", "2 3"];

const categories = computed(() =>
  Object.fromEntries(
    props.series.map((s, index) => [
      seriesKey(index),
      {
        name: s.name,
        color: s.color,
      },
    ]),
  ),
);
</script>
