import { z } from "zod";

export const loginFormSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export const registerPatientSchema = z.object({
  mrn: z
    .string()
    .trim()
    .min(4, "MRN must be at least 4 characters.")
    .max(32, "MRN must be under 32 characters."),
  fullName: z
    .string()
    .trim()
    .min(2, "Full name is required.")
    .max(120, "Full name is too long."),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
  phone: z
    .string()
    .trim()
    .min(7, "Enter a valid phone number.")
    .max(24, "Phone number is too long."),
  primaryDoctorId: z.string().trim().min(2, "Primary doctor ID is required."),
  department: z.string().trim().min(2, "Department is required."),
});

export const bookAppointmentSchema = z
  .object({
    patientId: z.string().trim().min(2, "Patient ID is required."),
    doctorId: z.string().trim().min(2, "Doctor ID is required."),
    department: z.string().trim().min(2, "Department is required."),
    startTime: z.string().datetime({ message: "Use an ISO-8601 timestamp." }),
    endTime: z.string().datetime({ message: "Use an ISO-8601 timestamp." }),
    reason: z.string().trim().min(2, "Reason for visit is required.").max(240),
    waitlisted: z.boolean().default(false),
  })
  .refine((val) => Date.parse(val.endTime) > Date.parse(val.startTime), {
    message: "End time must be after start time.",
    path: ["endTime"],
  });

export type LoginFormInput = z.infer<typeof loginFormSchema>;
export type RegisterPatientInput = z.infer<typeof registerPatientSchema>;
export type BookAppointmentInput = z.infer<typeof bookAppointmentSchema>;
