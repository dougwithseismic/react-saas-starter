/*
 * Admin → Site settings → Languages (PRD 54): the language the site's
 * addresses are in, and the other languages pages can be translated into,
 * each served under its own prefix. Every change saves at once.
 */
import {
  type SiteLanguageCode,
  type SiteLanguages,
  type SiteLanguagesInput,
  siteLanguage,
  siteLanguages,
  siteLanguagesSchema,
} from "@repo/contracts";
import {
  Button,
  Field,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { siteLanguagesOptions } from "./queries";

const name = (code: string) => siteLanguage(code)?.name ?? code;

function LanguagesForm({ saved }: { saved: SiteLanguages }) {
  const queryClient = useQueryClient();
  const ids = { default: useId(), add: useId() };
  const [adding, setAdding] = useState<SiteLanguageCode | "">("");
  const save = useMutation({
    mutationFn: (input: SiteLanguagesInput & { message: string }) =>
      post(
        "/api/admin/site/languages",
        siteLanguagesSchema,
        { defaultLanguage: input.defaultLanguage, languages: input.languages },
        "PUT",
      ),
    onSuccess: (next, input) => {
      queryClient.setQueryData(siteLanguagesOptions.queryKey, next);
      toast.success(input.message);
    },
    onError: (error) => toast.error(error.message),
  });
  const available = siteLanguages.filter(
    (language) =>
      language.code !== saved.defaultLanguage &&
      !saved.languages.includes(language.code),
  );
  const add = () => {
    if (!adding) return;
    save.mutate(
      {
        defaultLanguage: saved.defaultLanguage,
        languages: [...saved.languages, adding],
        message: `${name(adding)} added. Translate a page from Admin → Pages to publish it at /${adding}.`,
      },
      { onSuccess: () => setAdding("") },
    );
  };
  return (
    <>
      <Field
        find="languages.default"
        label="Default language"
        htmlFor={ids.default}
        hint="The language your pages are written in. They keep their addresses."
      >
        <Select
          value={saved.defaultLanguage}
          disabled={save.isPending}
          onValueChange={(code) =>
            save.mutate({
              defaultLanguage: code as SiteLanguageCode,
              languages: saved.languages.filter((item) => item !== code),
              message: `Your pages are now marked as ${name(code)}.`,
            })
          }
        >
          <SelectTrigger id={ids.default} className="max-w-72">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {siteLanguages.map((language) => (
              <SelectItem key={language.code} value={language.code}>
                {language.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="grid gap-2">
        <span className="text-foreground">Other languages</span>
        {saved.languages.length === 0 ? (
          <p className="text-muted-foreground leading-[1.6]">
            None yet. Add one to translate pages into it.
          </p>
        ) : (
          <ul
            aria-label="Other languages"
            className="m-0 grid list-none rounded-lg border border-(--fr-card-border) p-0"
          >
            {saved.languages.map((code) => {
              const language = siteLanguage(code);
              return (
                <li
                  key={code}
                  className="flex items-center gap-3 border-(--fr-card-border) border-b py-1.5 pr-1.5 pl-2.5 last:border-b-0"
                >
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate font-[550] text-foreground">
                      {language?.name ?? code}
                      {language && language.native !== language.name && (
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          · {language.native}
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-(--fr-text-muted) text-[12px]">
                      /{code}/…
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${language?.name ?? code}`}
                    disabled={save.isPending}
                    onClick={() =>
                      save.mutate({
                        defaultLanguage: saved.defaultLanguage,
                        languages: saved.languages.filter(
                          (item) => item !== code,
                        ),
                        message: `${name(code)} removed. Its translations are kept and come back if you add it again.`,
                      })
                    }
                  >
                    <X className="size-3.5" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <label htmlFor={ids.add} className="sr-only">
            Add a language
          </label>
          <Select
            value={adding}
            onValueChange={(code) => setAdding(code as SiteLanguageCode)}
          >
            <SelectTrigger id={ids.add} className="max-w-72">
              <SelectValue placeholder="Choose a language…" />
            </SelectTrigger>
            <SelectContent>
              {available.map((language) => (
                <SelectItem key={language.code} value={language.code}>
                  {language.name}
                  {language.native !== language.name
                    ? ` · ${language.native}`
                    : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="secondary"
            disabled={!adding}
            loading={save.isPending && !!adding}
            onClick={add}
          >
            <Plus />
            Add language
          </Button>
        </div>
      </div>
    </>
  );
}

export function LanguagesCard() {
  const languages = useQuery(siteLanguagesOptions);
  return (
    <SettingsCard
      find="languages"
      title="Languages"
      description={
        <>
          Serve pages in more languages. Each one lives under its own address,
          like /fr/pricing, with hreflang tags so search engines show the right
          one, and checkout opens in it. Translate pages from{" "}
          <Link to="/admin/pages">Pages</Link>.
        </>
      }
    >
      {languages.isPending ? (
        <Loading />
      ) : languages.isError ? (
        <QueryError error={languages.error} retry={() => languages.refetch()} />
      ) : (
        <LanguagesForm saved={languages.data} />
      )}
    </SettingsCard>
  );
}
