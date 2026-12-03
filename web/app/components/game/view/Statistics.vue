<template>
  <div class="flex flex-col gap-4 w-full">
    <p v-if="!standings" class="text-text-muted">Loading statistics…</p>
    <template v-else>
      <ResultsLineChart
        :title="`${metricLabel} per round`"
        :labels="labels"
        :series="series"
        :y-formatter="formatter"
      >
        <template #actions>
          <USelect v-model="metric" :items="metricItems" class="w-48" />
        </template>
      </ResultsLineChart>
      <p v-if="labels.length < 2" class="text-center text-sm text-text-muted">
        The chart fills up as rounds are completed.
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { GameStandings, StandingsPoint } from "#shared/types/game";
import { companyLabel } from "~/utils/gameStats";

const props = defineProps<{ standings: GameStandings | null }>();

type Metric = "capital" | "customers" | "quality" | "price" | "valuation";

const metricItems: { label: string; value: Metric }[] = [
  { label: "Capital", value: "capital" },
  { label: "Customers", value: "customers" },
  { label: "Quality", value: "quality" },
  { label: "Price", value: "price" },
  { label: "Valuation", value: "valuation" },
];
const money: Metric[] = ["capital", "price", "valuation"];

const metric = ref<Metric>("capital");
const metricLabel = computed(
  () => metricItems.find((m) => m.value === metric.value)?.label ?? "",
);
const formatter = computed(() =>
  money.includes(metric.value) ? formatMoney : (v: number) => v.toLocaleString(),
);

const labels = computed(() =>
  (props.standings?.companies[0]?.history ?? []).map((p) =>
    p.roundIndex === 0 ? "Start" : `R${p.roundIndex}`,
  ),
);
const series = computed(() =>
  (props.standings?.companies ?? []).map((c) => ({
    name: companyLabel(c),
    color: c.color,
    values: c.history.map((p: StandingsPoint) => p[metric.value]),
  })),
);
</script>
