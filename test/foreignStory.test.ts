import { describe, expect, it } from "vitest";
import { isForeignStory } from "../src/matching/foreignStory.js";

const story = (content: string, title = "Título") => ({ title, content });

describe("isForeignStory", () => {
  it("is foreign when another country is named twice and nothing is Portuguese", () => {
    expect(isForeignStory(story(
      "O Presidente norte-americano, Donald Trump, celebrou hoje a derrota do Partido Socialista de Pedro Sánchez nas eleições legislativas antecipadas em Espanha.",
      'Trump diz que derrota de Pedro Sánchez é uma "óptima notícia"',
    ), false)).toBe(true);
  });

  it("isn't, with a single passing mention", () => {
    expect(isForeignStory(story("O PS votou contra, como em Espanha."), false)).toBe(false);
  });

  it.each([
    "O PS português comentou as eleições em Espanha e a derrota de Sánchez.",
    "O PS da Madeira comentou as eleições em Espanha e a derrota de Sánchez.",
    "O Chega comentou as eleições em Espanha e a vitória do Vox.",
    "Em Lisboa, o PS comentou as eleições em Espanha e a derrota de Sánchez.",
  ])("isn't, when something ties it to Portugal: %s", (text) => {
    expect(isForeignStory(story(text), false)).toBe(false);
  });

  it("isn't, when it names a deputy, member of the Government, the President or a local official", () => {
    expect(isForeignStory(story("A derrota de Sánchez em Espanha foi comentada."), true)).toBe(false);
  });

  it("reads whole words only", () => {
    expect(isForeignStory(story("Os Romanos e a Parisiense falaram do PS e do PS."), false)).toBe(false);
  });
});
