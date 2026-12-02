<template>
  <UContainer class="flex flex-col h-9/10 w-3/4 min-w-dvh">
    <UStepper
      ref="stepper"
      v-model="activeStep"
      :disabled="true"
      :items="stepper_items"
      :ui="{
        root: 'w-full flex-1 min-h-0 bg-bg rounded-2xl p-6',
        icon: 'bg-text',
        separator: 'bg-border-accented',
        content: 'w-full flex-1 min-h-0',
      }"
    >
      <template #content="{ item }">
        <div class="flex h-full flex-col">
          <div class="min-h-0 flex-1">
            <FoyerOverview
              v-if="item?.value === 'foyer-setup' && settings"
              v-model="settings"
              :game-code="gameCode"
              :owner-id="settings.creatorId"
              :is-game-owner="isGameOwner"
              :players="players"
              @continue="stepper?.next()"
            />

            <FoyerCompany
              v-else-if="item?.value === 'company-setup' && settings"
              v-model="companies"
              :owner-id="settings.creatorId"
              :user-id="user?.id"
              :is-game-owner="isGameOwner"
              :players="players"
              :capacity="settings.nPlayers"
              @save="saveCompanyConfig"
            />
            <UCard
              v-else-if="item?.value === 'game-start'"
              variant="outline"
              title="Game starts in"
              :ui="{
                root: 'h-full w-full items-center justify-center',
                title: 'text-2xl',
                body: 'text-4xl text-center',
              }"
            >
              3
            </UCard>
          </div>

          <div class="flex py-2">
            <UButton
              label="Leave"
              variant="foyer"
              size="xl"
              class="bg-fancy-dark"
              @click="leaveFoyer"
            />
            <div v-if="stepper?.hasNext" class="ml-auto flex gap-2 h-full">
              <UButton
                label="Back"
                class="bg-fancy-dark disabled:opacity-0 hover:bg-fancy-dark/50 w-16"
                size="xl"
                variant="foyer"
                :disabled="!stepper?.hasPrev"
                @click="stepper?.prev()"
              />
              <UButton
                :label="activeStep === 'foyer-setup' ? 'Next' : 'Start'"
                class="disabled:opacity-0 w-16"
                size="xl"
                variant="foyer"
                :disabled="!stepper?.hasNext"
                @click="
                  activeStep === 'foyer-setup' ? stepper?.next() : startGame()
                "
              />
            </div>
          </div>
        </div>
      </template>
    </UStepper>
  </UContainer>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import type { StepperItem } from "@nuxt/ui";
import type { Company, CompanyConfig, Player } from "#shared/types/game";
import { COMPANY_COLOR_HEX } from "#shared/types/game";

definePageMeta({ middleware: "auth" });

const route = useRoute();
const { user } = useUserSession();
const gameCode: string = String(route.params.code);
const toast = useToast();
const players = ref<Player[]>([]);

const stepper = useTemplateRef("stepper");
const activeStep = ref("foyer-setup");
const stepper_items = ref<StepperItem[]>([
  {
    title: "Foyer Setup",
    value: "foyer-setup",
    icon: "i-myOwn-users",
  },
  {
    title: "Company Setup",
    value: "company-setup",
    icon: "i-myOwn-building-complex",
  },
  {
    title: "Game Start",
    value: "game-start",
    icon: "i-myOwn-gamepad-2",
  },
]);

let settings = ref<Game>();
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let closedByUs = false;

async function connectWebSocket() {
  // Fresh Ticket on every connection attempt
  const ticket = await $fetch<{ ticket: string }>(
    `/api/foyer/${gameCode}/ws-ticket`,
    { method: "POST" },
  );
  console.log("Obtained WebSocket ticket:", ticket.ticket);

  if (closedByUs) return;

  // Connect to WebSocket with the obtained ticket
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(
    `${protocol}//${location.host}/ws/game?ticket=${ticket.ticket}`,
  );

  // Handle incoming events from the Websocket
  socket.onmessage = async (event) => {
    const payloadEvent = JSON.parse(event.data);
    console.log(`Event received: ${JSON.stringify(payloadEvent)}`);

    if (
      payloadEvent.type === "kicked" &&
      String(payloadEvent.userId) === String(user.value?.id)
    ) {
      const description =
        payloadEvent.reason === "owner_left"
          ? "The foyer owner closed the foyer."
          : payloadEvent.reason === "left"
            ? "You left the foyer."
            : "The foyer owner removed you from the game.";

      toast.add({
        title: "Removed from foyer",
        description,
        color: "warning",
      });
      await navigateTo("/play");
      return;
    }

    if (
      payloadEvent.type === "joined" ||
      (payloadEvent.type === "kicked" && payloadEvent.reason !== "owner_left")
    ) {
      [players.value, companies.value] = await Promise.all([
        $fetch<Player[]>(`/api/game/${gameCode}/players`),
        $fetch<Company[]>(`/api/game/${gameCode}/companies`),
      ]);
    }

    if (payloadEvent.type === "settings_updated") {
      settings.value = payloadEvent.game;
    }

    if (payloadEvent.type === "company_updated") {
      replaceCompany(payloadEvent.company as Company);
    }

    if (payloadEvent.type === "started") {
			navigateTo(`/game/${gameCode}`);
    }
  };

  // Handle WebSocket close event
  socket.onclose = () => {
    if (closedByUs) return;
    reconnectTimer = setTimeout(connectWebSocket, 2000);
  };
}

// Connect WebSocket on component mount
onMounted(connectWebSocket);
// Disconnect WebSocket on component unmount
onBeforeUnmount(() => {
  closedByUs = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  socket?.close();
});

// Forwards the session cookie during SSR (a bare $fetch would not, causing a 401 on reload)
const requestFetch = useRequestFetch();

try {
  const game = await requestFetch<Game>(`/api/game/${gameCode}`, {
    method: "GET",
  });

  settings.value = game;

  if (game.status === "ongoing") navigateTo(`/game/${gameCode}`);
  else if (game.status === "done") navigateTo(`/results/${gameCode}`);

  players.value = await requestFetch<Player[]>(`/api/game/${gameCode}/players`, {
    method: "GET",
  });
} catch (error: any) {
  console.log(`error: ${error.message}`);
  toast.add({
    title: "Failure",
    description: error.statusMessage,
    color: "error",
  });
  navigateTo("/play");
}

const isGameOwner = computed(
  () =>
    !!settings.value &&
    !!user.value &&
    String(settings.value.creatorId) === String(user.value.id),
);

const { data: companies } = await useFetch<Company[]>(
  () => `/api/game/${gameCode}/companies`,
  { default: () => [] },
);

function replaceCompany(updatedCompany: Company) {
  const index = companies.value.findIndex(
    (company) => company.id === updatedCompany.id,
  );

  if (index === -1) {
    companies.value = [...companies.value, updatedCompany];
    return;
  }

  companies.value = companies.value.map((company, currentIndex) =>
    currentIndex === index ? updatedCompany : company,
  );
}

async function saveCompanyConfig(config: CompanyConfig) {
  try {
    const savedCompany = await $fetch<Company>("/api/company/update", {
      method: "PATCH",
      body: {
        gameCode,
        name: config.name,
        color: COMPANY_COLOR_HEX[config.color],
      },
    });

    replaceCompany(savedCompany);

    toast.add({
      title: "Company saved",
      color: "success",
    });
  } catch (error) {
    toast.add({
      title: "Could not save company",
      description: getApiErrorMessage(
        error,
        "Failed to save company settings.",
      ),
      color: "error",
    });
  }
}

async function leaveFoyer() {
  try {
    await $fetch<{ success: true }>(`/api/foyer/${gameCode}/update`, {
      method: "PATCH",
      body: { action: "leave" },
    });

    await navigateTo("/play");
  } catch (error) {
    toast.add({
      title: "Could not leave foyer",
      description: getApiErrorMessage(error, "Failed to leave the foyer."),
      color: "error",
    });
  }
}

async function startGame() {
  try {
    await $fetch(`/api/game/${gameCode}/start`, { method: "POST" });
    await navigateTo(`/game/${gameCode}`);
  } catch (error) {
    toast.add({
      title: "Failure",
      description: getApiErrorMessage(error, "Could not start the game."),
      color: "error",
    });
  }
}
</script>
