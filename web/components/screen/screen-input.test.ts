import { describe, expect, it } from "vitest";
import { ScreenRequest } from "@/lib/contracts";
import { EMPTY_SCREEN_FORM, type ScreenFormValues, validateScreenForm } from "./screen-input";

function form(overrides: Partial<ScreenFormValues>): ScreenFormValues {
  return { ...EMPTY_SCREEN_FORM, name: "Ivan Petrov", ...overrides };
}

function errorsFor(overrides: Partial<ScreenFormValues>) {
  const result = validateScreenForm(form(overrides));
  if (result.ok) throw new Error("expected the form to be rejected");
  return result.errors;
}

describe("validateScreenForm", () => {
  it("accepts a name alone and sends nothing else", () => {
    expect(validateScreenForm(form({}))).toEqual({ ok: true, request: { name: "Ivan Petrov" } });
  });

  it("trims the name, uppercases the country and reads the year as a number", () => {
    const result = validateScreenForm({ name: "  Ivan Petrov ", yearOfBirth: " 1975 ", country: "gb", type: "person" });
    expect(result).toEqual({
      ok: true,
      request: { name: "Ivan Petrov", dobYear: 1975, country: "GB", type: "person" },
    });
  });

  it("enforces the 2 to 200 character name range at the edges", () => {
    expect(errorsFor({ name: "" }).name).toBe("Enter the payee name.");
    expect(errorsFor({ name: "   " }).name).toBe("Enter the payee name.");
    expect(errorsFor({ name: "A" }).name).toBe("Use at least 2 characters.");
    expect(validateScreenForm(form({ name: "Al" })).ok).toBe(true);
    expect(validateScreenForm(form({ name: "x".repeat(200) })).ok).toBe(true);
    expect(errorsFor({ name: "x".repeat(201) }).name).toBe("Use 200 characters or fewer.");
  });

  it("accepts only four-digit years from 1900 to 2100", () => {
    for (const year of ["1900", "2100"]) expect(validateScreenForm(form({ yearOfBirth: year })).ok).toBe(true);
    for (const year of ["1899", "2101", "75", "19750", "1975.5", "abcd", "-1975"]) {
      expect(errorsFor({ yearOfBirth: year }).yearOfBirth, year).toBeTypeOf("string");
    }
  });

  it("accepts only two letters for the country", () => {
    for (const country of ["G", "GBR", "G1", "U.", "United Kingdom"]) {
      expect(errorsFor({ country }).country, country).toBe("Use a two-letter country code, for example GB.");
    }
    expect(validateScreenForm(form({ country: "ru" }))).toMatchObject({ ok: true, request: { country: "RU" } });
  });

  it("accepts the four listed types and rejects anything else", () => {
    for (const type of ["person", "organisation", "vessel", "aircraft"]) {
      expect(validateScreenForm(form({ type })).ok, type).toBe(true);
    }
    expect(errorsFor({ type: "unknown" }).type).toBe("Choose one of the listed types.");
    expect(errorsFor({ type: "Person" }).type).toBeTypeOf("string");
  });

  it("reports every failing field in one pass", () => {
    const errors = errorsFor({ name: "", yearOfBirth: "x", country: "ZZZ", type: "cat" });
    expect(Object.keys(errors).sort()).toEqual(["country", "name", "type", "yearOfBirth"]);
  });
});

describe("agreement with the ScreenRequest contract", () => {
  const names = ["", "A", "Al", "Ali", "x".repeat(200), "x".repeat(201)];
  const years = ["", "1899", "1900", "2100", "2101"];
  const countries = ["", "G", "GB", "GBR"];

  it("only sends requests the contract accepts, and rejects the same name lengths", () => {
    for (const name of names) {
      for (const yearOfBirth of years) {
        for (const country of countries) {
          const result = validateScreenForm({ name, yearOfBirth, country, type: "" });
          const contractOk = ScreenRequest.safeParse({
            name: name.trim(),
            ...(yearOfBirth && { dobYear: Number(yearOfBirth) }),
            ...(country && { country: country.toUpperCase() }),
          }).success;
          expect(result.ok, JSON.stringify({ name: name.length, yearOfBirth, country })).toBe(contractOk);
        }
      }
    }
  });
});
