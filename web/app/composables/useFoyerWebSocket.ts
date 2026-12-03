import { onBeforeUnmount, onMounted, type Ref } from "vue";
import type { Company, Game, Player } from "#shared/types/game";

type FoyerWebSocketOptions = {
  gameCode: string;
  getUserId: () => string | number | undefined;
  players: Ref<Player[]>;
  companies: Ref<Company[]>;
  settings: Ref<Game | undefined>;
};

export function useFoyerWebSocket({
  gameCode,
  getUserId,
  players,
  companies,
  settings,
}: FoyerWebSocketOptions) {
  const toast = useToast();

  let socket: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let closedByUs = false;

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

  function applyCompanyUpdate(updatedCompany: Company) {
    replaceCompany(updatedCompany);
    players.value = players.value.map((player) =>
      player.id === updatedCompany.id
        ? { ...player, ...updatedCompany }
        : player,
    );
  }

  async function connectWebSocket() {
    const ticket = await $fetch<{ ticket: string }>(
      `/api/foyer/${gameCode}/ws-ticket`,
      { method: "POST" },
    );

    if (closedByUs) return;

    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    socket = new WebSocket(
      `${protocol}//${location.host}/ws/game?ticket=${ticket.ticket}`,
    );

    socket.onmessage = async (event) => {
      const payloadEvent = JSON.parse(event.data);

      if (
        payloadEvent.type === "kicked" &&
        String(payloadEvent.userId) === String(getUserId())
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

      if (
        payloadEvent.type === "company_updated" ||
        payloadEvent.type === "ready_updated"
      ) {
        applyCompanyUpdate(payloadEvent.company as Company);
      }

      if (payloadEvent.type === "started") {
        navigateTo(`/game/${gameCode}`);
      }
    };

    socket.onclose = () => {
      if (closedByUs) return;
      reconnectTimer = setTimeout(connectWebSocket, 2000);
    };
  }

  onMounted(connectWebSocket);

  onBeforeUnmount(() => {
    closedByUs = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    socket?.close();
  });

  return { replaceCompany, applyCompanyUpdate };
}
