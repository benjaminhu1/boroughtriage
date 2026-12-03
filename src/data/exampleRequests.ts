/** SYNTHETIC example scenarios for the New Request form. */
import type { IssueLocation, RequestContext } from "../types";

export interface ExampleRequest {
  label: string;
  propertyId: string;
  unit: string;
  title: string;
  description: string;
  location: IssueLocation;
  duration?: string;
  context: RequestContext;
}

export const EXAMPLE_REQUESTS: ExampleRequest[] = [
  {
    label: "Active ceiling leak",
    propertyId: "riverside-house",
    unit: "3B",
    title: "Water coming through bathroom ceiling",
    description: "Water is pouring through the bathroom ceiling near the light fixture. The ceiling paint is bubbling and the floor is wet.",
    location: "Bathroom",
    duration: "About 20 minutes",
    context: { activeLeak: true },
  },
  {
    label: "No heat during winter",
    propertyId: "parkview-commons",
    unit: "7C",
    title: "No heat in apartment",
    description: "No heat in the whole apartment since last night. It's 18 degrees outside and the bedrooms are freezing.",
    location: "Bedroom",
    duration: "Since last night",
    context: { noHeat: true },
  },
  {
    label: "Electrical outlet sparking",
    propertyId: "hamilton-terrace",
    unit: "5D",
    title: "Kitchen outlet sparking",
    description: "The outlet next to the microwave sparked when I plugged in the toaster and now smells like burning plastic.",
    location: "Kitchen",
    context: { electricalSparking: true },
  },
  {
    label: "Broken dishwasher",
    propertyId: "astoria-gardens",
    unit: "1A",
    title: "Dishwasher won't start",
    description: "The dishwasher won't start. The lights come on but nothing happens when I press start. No leaking.",
    location: "Kitchen",
    duration: "Two days",
    context: {},
  },
  {
    label: "Slow-draining sink",
    propertyId: "lenox-court",
    unit: "6A",
    title: "Bathroom sink drains slowly",
    description: "The bathroom sink drains slowly. It doesn't overflow, but water sits in the basin for a few minutes.",
    location: "Bathroom",
    duration: "About a week",
    context: {},
  },
  {
    label: "Damaged cabinet door",
    propertyId: "hudson-heights",
    unit: "2C",
    title: "Kitchen cabinet door cracked",
    description: "One of the lower kitchen cabinet doors is cracked along the edge and the hinge is loose.",
    location: "Kitchen",
    context: {},
  },
];
