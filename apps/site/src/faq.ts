/** Questions people ask before they play, answered from the rules package and the policies. */
import { ROOM_SIZE_FREE, ROOM_SIZE_PRO } from "@rally/contract/room";
import { START } from "@rally/rules/glicko";
import { GROUP_SIZE, PROMOTED, RELEGATED } from "@rally/rules/leagues";
import { GHOST_OFFER_SECONDS, PAIR_LIMIT } from "@rally/rules/matchmaking";
import { LIST_PRICE_CENTS, TRIAL_DAYS, usd } from "@rally/rules/plans";
import { PLACEMENT_GAMES } from "@rally/rules/ratings";

export type Answer = { question: string; answer: string[]; link?: { href: string; label: string } };

export const FAQ: Answer[] = [
    {
        question: "Do I need an account to play?",
        answer: [
            "No. Your first duel runs in the app or in your browser without an account or payment. It's against a ghost, a labelled recording of a real player's run.",
            "Make an account with Apple, Google or your email address when you want to keep your rating, play live opponents, join a league and use rooms.",
        ],
    },
    {
        question: "What is a ghost?",
        answer: [
            `A ghost is a recorded run by a real player near your rating. Rally offers one when no live opponent turns up within ${GHOST_OFFER_SECONDS} seconds. Ghosts are labelled on every screen, and a ghost duel counts for half the rating change of a live one.`,
        ],
    },
    {
        question: "How are ratings worked out?",
        answer: [
            `Sprint, Reach and Recall each have their own Glicko-2 rating, starting at ${START.rating}. Your first ${PLACEMENT_GAMES} duels in a mode move it quickly while Rally learns your level. The result screen shows the maths behind every change.`,
        ],
    },
    {
        question: "How do leagues work?",
        answer: [
            `Each week you join a league of ${GROUP_SIZE} players near your level and earn points by playing. The week ends on Sunday at 21:00 your time. The top ${PROMOTED} move up a league and the bottom ${RELEGATED} move down.`,
        ],
    },
    {
        question: "Can I play with friends?",
        answer: [
            `Yes. Challenge a friend directly, or open a room and share its six-character code. Rooms hold up to ${ROOM_SIZE_FREE} players, or ${ROOM_SIZE_PRO} with Pro, and the host picks the mode, the length and whether it's rated. The same two players can play up to ${PAIR_LIMIT} rated games in 24 hours.`,
        ],
    },
    {
        question: "What does Pro cost?",
        answer: [
            `${usd(LIST_PRICE_CENTS.yearly)} a year or ${usd(LIST_PRICE_CENTS.monthly)} a month in the US. The App Store and Google Play charge the price for your country and show it before you pay.`,
            `You can start a ${TRIAL_DAYS}-day free trial once, from inside the app. Pro belongs to your account, so Pro bought on iPhone also works on Android. Cancel any time in your App Store or Google Play subscriptions.`,
        ],
    },
    {
        question: "Which devices does Rally run on?",
        answer: [
            "iPhone with iOS 26 or later, and Android phones with Android 10 or later. On an iPad the app runs in the iPhone layout. Your first duel also runs in a desktop or phone browser.",
        ],
    },
    {
        question: "How old do I need to be?",
        answer: [
            "You need to be 13 or older to make an account. Younger players can keep practising and playing unrated ghost duels on their device without one.",
            "Players aged 13 to 17 start with challenges from friends only and can't be found by username search. There are no ads, no chat and no photo uploads for anyone.",
        ],
    },
    {
        question: "Can I play with a screen reader?",
        answer: [
            "Menus, your profile, history and settings work with VoiceOver and TalkBack. Timed duels are visual races and don't work with a screen reader yet. Practice has an untimed mode that reads each question aloud.",
            "In Settings you can also switch to a left-handed or larger keypad, use blue instead of orange for your side, and reduce motion.",
        ],
    },
    {
        question: "How do I delete my account?",
        answer: [
            "In the app, open You, then Settings, then Account, then Delete account. Your account is switched off at once and deleted after 30 days unless you sign in again before then.",
        ],
        link: { href: "/delete-account/", label: "Deleting your account" },
    },
];
