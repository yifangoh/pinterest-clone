import { useTopics } from "../lib/hooks";
import { Field } from "./ui";

export type PinFieldValues = { title: string; description: string; alt_text: string; link_url: string; topic_slug: string };

/** Checks what was typed and turns it into what the database stores. */
export function readPinFields(values: PinFieldValues) {
  const errors: Partial<Record<keyof PinFieldValues, string>> = {};
  const title = values.title.trim();
  if (!title) errors.title = "Give the pin a title.";

  let link: string | null = values.link_url.trim() || null;
  if (link) {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(link)) link = `https://${link}`;
    try {
      const url = new URL(link);
      if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) throw new Error();
      link = url.href;
    } catch {
      errors.link_url = "Enter a web address, like example.com/recipe.";
    }
  }
  const fields = {
    title,
    description: values.description.trim(),
    alt_text: values.alt_text.trim(),
    link_url: link,
    topic_slug: values.topic_slug || null,
  };
  return { fields: Object.keys(errors).length ? null : fields, errors };
}

export function PinFields({
  values,
  errors,
  onChange,
}: {
  values: PinFieldValues;
  errors: Partial<Record<keyof PinFieldValues, string>>;
  onChange: (values: PinFieldValues) => void;
}) {
  const topics = useTopics();
  const set = (key: keyof PinFieldValues) => (event: { target: { value: string } }) => onChange({ ...values, [key]: event.target.value });
  return (
    <>
      <Field label="Title" error={errors.title}>
        <input value={values.title} onChange={set("title")} maxLength={100} />
      </Field>
      <Field label="Description" hint="Optional">
        <textarea value={values.description} onChange={set("description")} maxLength={800} rows={3} />
      </Field>
      <Field label="Topic" hint="Optional. Helps people find it.">
        <select value={values.topic_slug} onChange={set("topic_slug")}>
          <option value="">No topic</option>
          {topics.map((topic) => (
            <option key={topic.slug} value={topic.slug}>
              {topic.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Link" hint="Optional. Where the pin came from." error={errors.link_url}>
        <input value={values.link_url} onChange={set("link_url")} inputMode="url" autoCapitalize="none" maxLength={2000} />
      </Field>
      <Field label="Picture description" hint="Optional. Read aloud to people who can't see the picture.">
        <input value={values.alt_text} onChange={set("alt_text")} maxLength={300} />
      </Field>
    </>
  );
}
