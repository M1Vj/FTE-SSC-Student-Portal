import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { OfficerDirectory } from "../src/components/public/officer-directory";
import { fixturePublicBoardRepository } from "../src/domain/public-board-fixture";

it("renders initials for fixture officers whose portraitPath is absent", async () => {
  const board = await fixturePublicBoardRepository.getPublicBoard();
  if (board.state !== "ready") throw new Error("Expected fixture board");
  const publication = {
    ...board.publication,
    people: board.publication.people.map((person) => ({ ...person, portraitPath: undefined })),
  };
  const markup = renderToStaticMarkup(
    createElement(OfficerDirectory, { publication, term: board.term }),
  );
  expect(markup).toMatch(/class="officer-initials" aria-hidden="true">[A-Z]{2}<\/span>/);
  expect(markup).not.toContain('alt="Portrait of');
  expect(markup).not.toContain('src="/mock/officers/');
});
