import { zodResolver } from "@hookform/resolvers/zod";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@repo/design-system/components/ui/form";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { ComponentProps } from "react";
import { useForm } from "react-hook-form";
import { action } from "storybook/actions";
import * as z from "zod";

const formSchema = z.object({
  username: z.string().min(2, {
    message: "Username must be at least 2 characters.",
  }),
});

const ProfileForm = (args: Partial<ComponentProps<typeof Form>>) => {
  const form = useForm<z.infer<typeof formSchema>>({
    defaultValues: {
      username: "",
    },
    resolver: zodResolver(formSchema),
  });
  return (
    <Form {...args} {...form}>
      <form
        className="space-y-8"
        onSubmit={(event) => {
          void form.handleSubmit(action("onSubmit"))(event);
        }}
      >
        <FormField
          control={form.control}
          name="username"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Username</FormLabel>
              <FormControl>
                <input
                  className="w-full rounded-md border border-input bg-background px-3 py-2"
                  placeholder="username"
                  {...field}
                />
              </FormControl>
              <FormDescription>
                This is your public display name.
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <button
          className="rounded bg-primary px-4 py-2 text-primary-foreground"
          type="submit"
        >
          Submit
        </button>
      </form>
    </Form>
  );
};

/**
 * Building forms with React Hook Form and Zod.
 */
const meta: Meta<typeof Form> = {
  argTypes: {},
  component: Form,
  render: (args) => <ProfileForm {...args} />,
  tags: ["autodocs"],
  title: "ui/Form",
} satisfies Meta<typeof Form>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * The default form of the form.
 */
export const Default: Story = {};
