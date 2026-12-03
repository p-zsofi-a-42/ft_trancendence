<template>
  <ul class="flex flex-col gap-2">
    <li
      v-for="item in companyItems"
      :key="item.key"
      class="flex items-center gap-3 rounded-xl border border-border-accented p-3"
    >
      <div v-if="item.company" class="flex w-full items-center gap-3">
        <UUser
          :name="item.company.name || 'Unnamed company'"
          :description="getPlayer(item.company)?.user.name"
          class="min-w-0 flex-1"
        >
          <template #avatar>
            <span
              class="flex size-8 shrink-0 items-center justify-center rounded-full"
              :style="{ backgroundColor: item.company.color }"
            >
              <UIcon name="i-myOwn-building" class="text-white" />
            </span>
          </template>
        </UUser>
        <div v-if="getPlayer(item.company)?.ready" class="shrink-0">
          <UTooltip text="Ready" :content="{ side: 'left' }">
            <UIcon name="i-myOwn-check" class="bg-success" />
          </UTooltip>
        </div>
      </div>

      <div
        v-else
        class="flex items-center gap-3"
        role="status"
        :aria-label="`Waiting for company ${item.index + 1}`"
      >
        <USkeleton class="size-8 rounded-full" aria-hidden="true" />
        <div class="flex flex-col gap-1">
          <USkeleton class="h-4 w-28 rounded" aria-hidden="true" />
          <USkeleton class="h-3 w-20 rounded" aria-hidden="true" />
        </div>
      </div>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { Company, Player } from "#shared/types/game";
import { tooltip } from "#build/ui";

const props = defineProps<{
  companies: Company[];
  players: Player[];
  capacity: number;
}>();

const companyItems = computed(() => {
  const count = Math.max(props.capacity, props.companies.length);

  return Array.from({ length: count }, (_, index) => {
    const company = props.companies[index];

    return {
      company,
      index,
      key: company?.id ?? `empty-${index}`,
    };
  });
});

function getPlayer(company: Company): Player | undefined {
  return props.players.find((player) => player.userId === company.userId);
}
</script>
