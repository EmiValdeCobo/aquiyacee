export interface CardTomb {
  id: string;
  slug: string;
  project_name: string;
  description: string | null;
  memorable: string | null;
  github_username: string;
  github_verified: boolean;
  design: "classic" | "slab" | "obelisk" | "pixel";
  palette: "granite" | "marble" | "sandstone" | "slate" | "moss" | "dusk";
  created_at: string;
}
