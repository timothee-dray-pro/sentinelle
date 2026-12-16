import { z } from "zod";

// Validation messages are shown in the dashboard (rule editor, forms): the interface is in French.
z.config(z.locales.fr());
