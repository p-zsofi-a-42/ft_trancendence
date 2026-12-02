<script setup lang="ts">
import type { UserSummary } from "#shared/types/friends";

definePageMeta({ middleware: "auth" });

const route = useRoute();
const id = computed(() => String(route.params.id));
const { onlineIds } = usePresence();

const { data: user, error } = await useFetch<UserSummary>(
  () => `/api/users/${id.value}`,
);
const online = computed(() => onlineIds.value.includes(id.value));
</script>

<template>
  <UContainer class="py-4">
    <UCard v-if="user" :ui="{ root: 'text-text' }">
      <template #header>
        <div class="flex items-center gap-3">
          <CustomUser :user="user" size="3xl" />
          <UBadge
            :label="online ? 'Online' : 'Offline'"
            :color="online ? 'success' : 'neutral'"
            variant="subtle"
          />
        </div>
      </template>
      <h3 class="font-semibold">Game stats</h3>
      <p>Game stats coming soon.</p>
    </UCard>
    <UCard v-else-if="error" :ui="{ root: 'text-text' }">
      <p>Profile not available.</p>
    </UCard>
    <UButton to="/social" label="Back to Social" variant="ghost" class="mt-2" />
  </UContainer>
</template>
