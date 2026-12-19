import { Screen, Logo } from "./ui.tsx";

/**
 * The lobby, the Play tab (product.md 2.1): the selected mode's rating card, the three mode tiles,
 * the Rated, Unrated and Friend switch, Play, and the daily and practice rows.
 */
export function Lobby() {
    return <Screen header={<Logo />} padded testID="lobby-screen" />;
}
