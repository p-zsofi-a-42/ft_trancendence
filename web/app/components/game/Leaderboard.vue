<template>
  <ol class="flex flex-col gap-2">
    <li
      v-for="c in ranked"
      :key="c.id"
      class="flex items-center gap-3 rounded-xl bg-elevated/50 px-3 py-2 min-w-0"
      :class="c.id === myCompanyId ? 'ring-2 ring-primary' : ''"
    >
      <span class="w-6 text-center text-lg font-bold">{{ c.rank }}</span>
      <span
        class="size-3 shrink-0 rounded-full"
        :style="{ backgroundColor: c.color }"
      />
      <div class="min-w-0 flex-1">
        <p class="truncate font-semibold">{{ c.label }}</p>
        <p v-if="!compact" class="truncate text-xs text-text-muted">
          {{ c.playerName }} · {{ c.latest.customers }} customers
        </p>
      </div>
      <div class="text-right">
        <p class="text-sm font-semibold">
          {{ formatMoney(c.latest.valuation) }}
        </p>
        <p
          v-if="c.previousRank !== undefined && c.previousRank !== c.rank"
          class="text-xs"
          :class="c.rank < c.previousRank ? 'text-success' : 'text-error'"
        >
          <UIcon
            :name="
              c.rank < c.previousRank
                ? 'i-myOwn-arrow-up'
                : 'i-myOwn-arrow-down'
            "
            class="align-middle"
          />
          {{ Math.abs(c.previousRank - c.rank) }}
        </p>
      </div>
    </li>
  </ol>
</template>

<script setup lang="ts">
import type { RankedCompany } from "~/utils/gameStats";

defineProps<{
  ranked: RankedCompany[];
  myCompanyId?: number;
  compact?: boolean;
}>();
</script>
