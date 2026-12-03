<!-- HTML CONTENT -->
<template>
  <div class="h-[90vh] w-full my-4">
    <UButton
      class="mobile-sidebar-toggle mobile-sidebar-toggle--left"
      :icon="
        leftOpen ? 'i-lucide-panel-left-close' : 'i-lucide-panel-left-open'
      "
      :aria-label="leftOpen ? 'Close game menu' : 'Open game menu'"
      @click="leftOpen = !leftOpen"
    />
    <UButton
      class="mobile-sidebar-toggle mobile-sidebar-toggle--right"
      :icon="
        rightOpen ? 'i-lucide-panel-right-close' : 'i-lucide-panel-right-open'
      "
      :aria-label="rightOpen ? 'Close news sidebar' : 'Open news sidebar'"
      @click="rightOpen = !rightOpen"
    />
    <USplitter
      ref="gameSplitter"
      id="game-layout"
      :items="splitterItems"
      disabled
    >
      <template #left>
        <CustomSidebar title="Menu" :is-wide="isWide" v-model:isOpen="leftOpen">
          <UTabs
            v-model="activeTab"
            :items="tabsItems"
            orientation="vertical"
            :content="false"
            size="xl"
            :ui="{
              root: 'mt-4',
              list: 'w-full gap-2',
            }"
          />
        </CustomSidebar>
      </template>

      <template #main>
        <main class="flex flex-col h-full w-full min-w-0 gap-6 overflow-auto">
          <header
            class="grid grid-cols-[minmax(0,1fr)_minmax(7.5rem,max-content)_minmax(0,1fr)]"
          >
            <div
              class="flex h-14 min-w-0 items-center gap-4 px-3 border-3 border-r-0 border-primary rounded-bl-2xl bg-bg"
            >
              <span
                class="flex items-center gap-1 font-semibold"
                title="Capital"
              >
                <UIcon name="i-lucide-wallet" />{{ formatMoney(money) }}
              </span>
              <span class="hidden items-center gap-1 sm:flex" title="Customers">
                <UIcon name="i-lucide-users" />{{ results?.customers ?? 0 }}
              </span>
            </div>

            <div
              :class="[
                'border-4 border-primary rounded-b-2xl text-center p-2 inset-1 z-10 text-text',
                remainingMs < 10000 ? 'bg-fancy-dark' : 'bg-bg',
              ]"
            >
              <h1 class="text-3xl font-bold">{{ roundTimer }}</h1>
              <p>Round {{ currentRound }} / {{ maxRounds }}</p>
              <UProgress
                class="mt-1"
                size="xs"
                :model-value="timerProgress"
                :max="100"
                :color="remainingMs < 10000 ? 'error' : 'primary'"
              />
            </div>
            <div
              class="flex items-center justify-end gap-4 h-14 min-w-0 border-3 border-l-0 border-primary rounded-br-2xl bg-bg text-right"
            >
              <span
                v-if="me"
                class="hidden items-center gap-1 pl-3 sm:flex"
                title="Your rank by valuation"
              >
                <UIcon name="i-lucide-trophy" />#{{ me.rank }} ·
                {{ formatMoney(me.latest.valuation) }}
              </span>
              <UModal
                v-model:open="pauseModalOpen"
                :close="false"
                :dismissible="false"
                :ui="{
                  content: 'w-fit rounded-2xl',
                  header: 'justify-center text-center',
                  footer: 'justify-center',
                }"
              >
                <UButton
                  icon="i-lucide-pause"
                  class="rounded-l-none rounded-t-none min-w-12 min-h-full justify-center"
                  :disabled="!isGameOwner"
                  @click="pauseRound"
                />
                <template #title> Game paused </template>
                <template #description>
                  Wait for the game owner to resume.
                </template>
                <template #footer>
                  <UButton
                    label="Resume"
                    :disabled="!isGameOwner"
                    :loading="!isGameOwner"
                    @click="resumeRound"
                  />
                </template>
              </UModal>
            </div>
          </header>

          <section class="min-h-0 flex-1 rounded-2xl bg-bg p-4">
            <GameViewOverview
              v-if="activeTab === 'overview' && results"
              :resize="overviewResize"
              :results="results"
              :standings="standings"
              :ranked="ranked"
              :my-company-id="myCompany?.id"
            />
            <GameViewStatistics
              v-if="activeTab === 'statistics'"
              :standings="standings"
            />
            <GameViewFinance
              v-if="activeTab === 'finance'"
              :user-id="user?.id"
              v-model="results"
            />
            <GameViewSales
              v-if="activeTab === 'sales'"
              :user-id="user?.id"
              v-model="results"
            />
            <GameViewDevelopment
              v-if="activeTab === 'development'"
              :user-id="user?.id"
              v-model="results"
            />
          </section>
        </main>
      </template>

      <template #right>
        <CustomSidebar
          title="News"
          side="right"
          :is-wide="isWide"
          v-model:isOpen="rightOpen"
        >
          <div class="flex flex-col gap-4 overflow-y-auto p-3">
            <section>
              <h3 class="mb-2 text-center text-lg font-semibold">Standings</h3>
              <GameLeaderboard
                :ranked="ranked"
                :my-company-id="myCompany?.id"
                compact
              />
            </section>
            <section>
              <h3 class="mb-2 text-center text-lg font-semibold">Latest</h3>
              <GameNewsFeed :items="news" />
            </section>
          </div>
        </CustomSidebar>
      </template>
    </USplitter>
  </div>
</template>

<!-- LOGIC -->
<script setup lang="ts">
import type {
  Game,
  Company,
  Round,
  RoundData,
  GameStandings,
} from "#shared/types/game";
import type { SplitterItem, TabsItem } from "@nuxt/ui";
import { nextTick, useTemplateRef, watch } from "vue";

definePageMeta({ middleware: "auth" });

type GameTab = "overview" | "statistics" | "finance" | "sales" | "development";
type RoundStateEvent = RoundData & { type: "round_state_changed" };

const code = useRoute().params.code as string;
const activeTab = ref<GameTab>("overview");
const standings = ref<GameStandings | null>(null);
const myCompany = ref<Company | null>(null);

const roundTimer = ref("--:--");
const currentRound = ref(0);
const maxRounds = ref(0);

const splitter = useTemplateRef("gameSplitter");
const isWide = ref(false);
const leftOpen = ref(false);
const rightOpen = ref(false);
const overviewResize = ref(true);
const pauseModalOpen = ref(false);

let sidebarQuery: MediaQueryList | undefined;
let gridQuery: MediaQueryList | undefined;

function syncSidebarDefaults() {
  const openByDefault = sidebarQuery?.matches ?? false;

  isWide.value = openByDefault;
  leftOpen.value = openByDefault;
  rightOpen.value = openByDefault;
}

function syncOverviewGrid() {
  overviewResize.value = !(gridQuery?.matches ?? false);
}

const { user } = useUserSession();
// Forwards the session cookie during SSR (a bare $fetch would not, causing a 401 on reload)
const requestFetch = useRequestFetch();
const game = await requestFetch<Game>(`/api/game/${code}`, { method: "GET" });
const isGameOwner = String(game.creatorId) === user.value.id;

// TODO: provisional redirect
try {
  console.log("User session:", JSON.stringify(user.value));
  console.log("Game data:", JSON.stringify(game));
  maxRounds.value = game.nRounds;
  const companies = await requestFetch<Company[]>(
    `/api/game/${code}/companies`,
    {
      method: "GET",
    },
  );
  if (game.status === "created") navigateTo(`/foyer/${game.idCode}`);
  else if (game.status === "done") navigateTo(`/results/${game.idCode}`);
  myCompany.value =
    companies.find(
      (c: Company) => String(c.userId) === String(user.value.id),
    ) ?? null;
  if (!myCompany.value) navigateTo("/play");
} catch (error) {
  console.error("Error fetching game data:", error);
}

let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let closedByUs = false;
let timerId: ReturnType<typeof setInterval> | undefined;

const roundData = ref<Round | null>(null);
const results = ref<RoundResult | null>(null);
const remainingMs = ref(0);

const money = computed(() => results.value?.capital ?? 0);
const timerProgress = computed(() => {
  const total = game.minutesPerRound * 60_000;
  return total > 0 ? Math.min(100, (remainingMs.value / total) * 100) : 0;
});
const ranked = computed(() =>
  standings.value ? rankStandings(standings.value) : [],
);
const me = computed(() =>
  ranked.value.find((c) => c.id === myCompany.value?.id),
);
const news = computed(() =>
  standings.value ? deriveNews(standings.value, myCompany.value?.id) : [],
);

async function loadStandings() {
  try {
    standings.value = await $fetch<GameStandings>(
      `/api/game/${code}/standings`,
    );
  } catch (error) {
    console.error("Could not load the standings:", error);
  }
}

function stopTimer() {
  if (timerId !== undefined) clearInterval(timerId);
  timerId = undefined;
}

function startTimer() {
  stopTimer();

  timerId = setInterval(() => {
    if (roundData.value?.status !== "ongoing") {
      stopTimer();
      return;
    }

    remainingMs.value = Math.max(remainingMs.value - 1000, 0);
    setTimer(remainingMs.value);

    if (remainingMs.value === 0) stopTimer();
  }, 1000);
}

function applyRoundState({ round, serverNow }: RoundData) {
  roundData.value = round;
  currentRound.value = round.index + 1;
  remainingMs.value = Math.max(
    new Date(round.endsAt).getTime() - new Date(serverNow).getTime(),
    0,
  );
  setTimer(remainingMs.value);

  if (round.status === "paused") {
    pauseModalOpen.value = true;
    stopTimer();
    return;
  }

  pauseModalOpen.value = false;

  if (round.status === "ongoing" && remainingMs.value > 0) {
    startTimer();
  } else {
    stopTimer();
  }
}

async function pauseRound() {
  const activeRound = roundData.value;
  if (!activeRound || activeRound.status !== "ongoing") return;

  const state = await $fetch<RoundData>(
    `/api/game/rounds/${activeRound.id}/state`,
    { method: "POST" },
  );
  applyRoundState(state);

  activeRound.status = "paused";
}

async function resumeRound() {
  const activeRound = roundData.value;
  if (!activeRound || activeRound.status !== "paused") return;

  const state = await $fetch<RoundData>(
    `/api/game/rounds/${activeRound.id}/state`,
    { method: "POST" },
  );
  applyRoundState(state);

  activeRound.status = "ongoing";
}

async function connectWebSocket() {
  // Fresh Ticket on every connection attempt
  const ticket = await $fetch<{ ticket: string }>(
    `/api/foyer/${code}/ws-ticket`,
    { method: "POST" },
  );
  console.log("Obtained WebSocket ticket (game):", ticket.ticket);
  // Connect to WebSocket with the obtained ticket
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(
    `${protocol}//${location.host}/ws/game?ticket=${ticket.ticket}`,
  );

  // Handle incoming events from the Websocket
  socket.onmessage = async (event) => {
    const payloadEvent = JSON.parse(event.data) as
      | RoundStateEvent
      | { type: "round_finished"; round: RoundData }
      | { type: "game_over" };

    console.log(`Event received: ${JSON.stringify(payloadEvent)}`);

    if (payloadEvent.type === "round_state_changed") {
      applyRoundState(payloadEvent);
    } else if (payloadEvent.type == "round_finished") {
      await setUpTimer();
    } else if (payloadEvent.type == "game_over") {
      navigateTo(`/results/${code}`);
    }
  };

  socket.onopen = () => {
    void setUpTimer();
  };

  // Handle WebSocket close event
  socket.onclose = () => {
    if (closedByUs) return;
    reconnectTimer = setTimeout(connectWebSocket, 2000);
  };
}

function setTimer(diff: number) {
  if (diff < 0) {
    roundTimer.value = "--:--";
    return;
  }

  const minutes = String(Math.floor(diff / 60000)).padStart(2, "0");
  const seconds = String(Math.floor((diff % 60000) / 1000)).padStart(2, "0");
  roundTimer.value = `${minutes}:${seconds}`;
}

async function setUpTimer() {
  try {
    // The last round has no next round: once the game is over, show the results
    const current = await $fetch<Game>(`/api/game/${code}`, { method: "GET" });
    if (current.status === "done") {
      stopTimer();
      await navigateTo(`/results/${code}`);
      return;
    }
    const state = await $fetch<RoundData>(`/api/game/${code}/round`, {
      method: "GET",
    });
    results.value = await $fetch<RoundResult>(
      `/api/game/rounds/${state.round.id}/${state.round.gameId}/results`,
      { method: "GET" },
    );
    console.log(`results.value: ${JSON.stringify(results.value)}`);
    applyRoundState(state);
    await loadStandings();
  } catch (error: any) {
    console.error("Error fetching game data:", error);
  }
}

onMounted(async () => {
  await connectWebSocket();
  sidebarQuery = window.matchMedia("(min-width: 1668px)");
  gridQuery = window.matchMedia("(min-width: 960px)");

  syncSidebarDefaults();
  syncOverviewGrid();

  sidebarQuery.addEventListener("change", syncSidebarDefaults);
  gridQuery.addEventListener("change", syncOverviewGrid);
});

onBeforeUnmount(() => {
  // Disconnect WebSocket on component unmount
  closedByUs = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (timerId !== undefined) clearInterval(timerId);
  socket?.close();
});

watch(
  [leftOpen, rightOpen],
  async ([left, right]) => {
    await nextTick();

    const panels = splitter.value?.panelsRef;
    if (!panels) return;

    if (left) panels[0]?.expand();
    else panels[0]?.collapse();

    if (right) panels[2]?.expand();
    else panels[2]?.collapse();
  },
  { flush: "post", immediate: true },
);

const splitterItems: SplitterItem[] = [
  {
    id: "game-left",
    slot: "left",
    defaultSize: 15,
    minSize: 0,
    maxSize: 15,
    collapsible: true,
    collapsedSize: 0,
  },
  {
    id: "game-main",
    slot: "main",
    defaultSize: 70,
    minSize: 50,
    maxSize: 100,
    class: "min-w-0",
  },
  {
    id: "game-right",
    slot: "right",
    defaultSize: 15,
    minSize: 0,
    maxSize: 15,
    collapsible: true,
    collapsedSize: 0,
  },
];

const tabsItems: TabsItem[] = [
  { label: "Overview", value: "overview" },
  { label: "Statistics", value: "statistics" },
  { label: "Finance", value: "finance" },
  { label: "Sales", value: "sales" },
  { label: "Development", value: "development" },
];
</script>

<style lang="css" scoped>
.mobile-sidebar-toggle {
  position: fixed;
  top: 50%;
  z-index: 50;
  transform: translateY(-50%);
}

.mobile-sidebar-toggle--left {
  left: 0.5rem;
}

.mobile-sidebar-toggle--right {
  right: 0.5rem;
}

@media (min-width: 640px) {
  .mobile-sidebar-toggle {
    display: none;
  }
}
</style>
