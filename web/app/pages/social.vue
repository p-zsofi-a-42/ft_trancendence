<script setup lang="ts">
import type { FriendshipResult, SearchResult, SocialActivity } from "#shared/types/friends";
import type { TabsItem } from "@nuxt/ui";
import type { FriendEntry } from "#shared/types/friends";

const { data: user, error } = await useFetch("/api/auth/profile");
if (error.value) {
  await navigateTo("/login");
}

const { data: friends } = useFetch<FriendEntry[]>("/api/friends", {
  key: "friends-list",
  default: () => [],
});
const { data: activity } = useNuxtData<SocialActivity>("social-activity");

async function markSocialSeen() {
  activity.value = await $fetch<SocialActivity>("/api/social/seen", { method: "POST" });
}

onMounted(markSocialSeen);
// Events arriving while this page is open are seen right away instead of showing the indicator
watch(
  () => activity.value?.unseen,
  (unseen) => {
    if (unseen) markSocialSeen();
  },
);

const incomingCount = computed(
  () => (friends.value ?? []).filter((f) => f.friendship === "incoming").length,
);

const socialItems = computed<TabsItem[]>(() => [
  {
    label: "Friends",
    slot: "friends",
  },
{
  label: "Requests",
  slot: "requests",
  badge: incomingCount.value
    ? { label: incomingCount.value, color: "error", variant: "solid", size: "sm" }
    : undefined,
  ui: { trailingBadge: "font-bold rounded-full" },
},
  {
    label: "Blocked",
    slot: "blocks",
  },
  {
    label: "Add a Friend",
    slot: "add",
  },
]);

</script>


<template>
  <UContainer class="h-full py-4">
    <UTabs
      :items="socialItems"
      :ui="{
        root: 'bg-accented/70 rounded-2xl p-4 h-full',
        content: 'h-full text-text text-center m-2',
      }"
    >
      <template #friends>
        <SocialFriendList />
      </template>
      <template #requests>
        <SocialGetRequest />
      </template>
      <template #blocks>
        <SocialBlockedList />
      </template>
      <template #add>
        <SocialSendRequest />
      </template>
    </UTabs>
  </UContainer>
</template>
