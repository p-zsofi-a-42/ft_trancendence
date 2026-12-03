<template>
  <UContainer class="flex flex-col h-9/10 items-center min-w-dvh">
    <UCard
      v-if="user"
      :ui="{
        root: 'text-text flex h-full w-full flex-col',
        body: 'flex flex-1 flex-col',
      }"
      variant="soft"
    >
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
      <div class="flex flex-1 flex-col items-center justify-center gap-2">
        <UIcon name="i-myOwn-ghost" class="size-20" />
        <p class="text-sm">No further information</p>
      </div>
    </UCard>

    <UCard v-else-if="error" :ui="{ root: 'text-text' }">
      <p>Profile not available.</p>
    </UCard>
    <UButton
      icon="i-myOwn-arrow-left"
      label="Back"
      variant="ghost"
      class="mt-2"
      @click="goBack"
    />
  </UContainer>
</template>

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

const router = useRouter();
// Without history (direct link or reload) there is nothing to go back to
function goBack() {
  if (window.history.state?.back) router.back();
  else navigateTo("/social");
}
</script>
