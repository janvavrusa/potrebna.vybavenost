import csv
import unittest
from email.message import Message
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

import refresh_capacity_sources as sources


class PublicSourceRetryTests(unittest.TestCase):
    def test_jakouskolu_429_waits_for_retry_after_before_retrying(self):
        headers = Message()
        headers["Retry-After"] = "7"
        rate_limit = HTTPError(
            "https://jakouskolu.cz/school/123456789/example",
            429,
            "Too Many Requests",
            headers,
            None,
        )
        response = MagicMock()
        response.__enter__.return_value = response
        response.status = 200
        response.read.return_value = b"school page"

        with (
            patch.object(sources, "urlopen", side_effect=[rate_limit, response]) as open_url,
            patch.object(sources.time, "sleep") as sleep,
            patch.object(sources, "SCHOOL_REQUEST_GAP_SECONDS", 0),
        ):
            result = sources.fetch_bytes("https://jakouskolu.cz/school/123456789/example")

        self.assertEqual(result, b"school page")
        self.assertEqual(open_url.call_count, 2)
        sleep.assert_called_once_with(7.0)


class SocialCapacityClassificationTests(unittest.TestCase):
    def test_ambulatory_categories_get_a_catalog_ref(self):
        self.assertEqual(
            sources.social_capacity_ref(
                "poradenství",
                "odborné sociální poradenství",
                "poradenství",
            ),
            "SOCIAL_AMBULATORY_SOCIAL_CARE",
        )

    def test_low_threshold_service_gets_a_catalog_ref(self):
        self.assertEqual(
            sources.social_capacity_ref(
                "nízkoprahové zařízení pro děti a mládež",
                "nízkoprahové zařízení pro děti a mládež",
                "služby pro děti a rodiny",
            ),
            "SOCIAL_LOW_THRESHOLD_DAY_CENTER",
        )

    def test_object_only_social_services_get_a_catalog_ref(self):
        cases = [
            ("středisko osobní hygieny", "SOCIAL_AMBULATORY_SOCIAL_CARE"),
            ("zdravotní ošetřovatelská péče", "SOCIAL_AMBULATORY_SOCIAL_CARE"),
            ("jídlo", "SOCIAL_AMBULATORY_SOCIAL_CARE"),
            ("Senior BUS", "SOCIAL_AMBULATORY_SOCIAL_CARE"),
            ("systém tísňového volání", "SOCIAL_AMBULATORY_SOCIAL_CARE"),
        ]
        for service_name, expected in cases:
            with self.subTest(service_name=service_name):
                self.assertEqual(
                    sources.social_capacity_ref(
                        service_name,
                        service_name,
                        "",
                    ),
                    expected,
                )

    def test_chovanek_uses_ambulatory_social_care_ref(self):
        self.assertEqual(
            sources.social_capacity_ref(
                "dětské centrum rodinného typu",
                "dětské centrum rodinného typu",
                "ambulantní sociální služby",
            ),
            "SOCIAL_AMBULATORY_SOCIAL_CARE",
        )

    def test_counseling_single_record_is_not_treated_as_one_client_capacity(self):
        service_text = " ".join((
            "odborné sociální poradenství",
            "poradenství",
            "Poradna MAGDALENIUM",
        ))
        self.assertTrue(
            sources.is_ambulatory_capacity_placeholder(
                1,
                "SOCIAL_AMBULATORY_SOCIAL_CARE",
                service_text,
                False,
            )
        )

    def test_supplemental_social_services_have_coordinates_and_capacity(self):
        by_name = {
            item["facility_name"]: item
            for item in sources.SUPPLEMENTAL_SOCIAL_FACILITIES
        }
        self.assertEqual(by_name["Klokánek Brno"]["map_capacity"], "16")
        self.assertEqual(by_name["Chovánek – dětské centrum rodinného typu"]["map_capacity"], "20")
        self.assertEqual(by_name["Chovánek – dětské centrum rodinného typu"]["map_capacity_unit"], "dětí")
        self.assertEqual(
            by_name["Chovánek – dětské centrum rodinného typu"]["map_capacity_ref"],
            "SOCIAL_AMBULATORY_SOCIAL_CARE",
        )
        self.assertEqual(
            by_name["Chovánek – dětské centrum rodinného typu"]["map_capacity_source"],
            "Oficiální web Chovánek",
        )
        for item in by_name.values():
            self.assertTrue(item["latitude"])
            self.assertTrue(item["longitude"])

    def test_jonas_capacity_is_kept_for_the_named_omi_location(self):
        with sources.SOCIAL_OUTPUT.open(encoding="utf-8-sig", newline="") as stream:
            jonas = next(
                row for row in csv.DictReader(stream, delimiter=";")
                if row["facility_name"] == "Nízkoprahové zařízení pro děti a mládež Jonáš"
            )

        self.assertEqual(float(jonas["map_capacity"]), 56 / 3)
        self.assertEqual(jonas["map_capacity_unit"], "klientů")
        self.assertEqual(jonas["map_capacity_ref"], "SOCIAL_LOW_THRESHOLD_DAY_CENTER")


if __name__ == "__main__":
    unittest.main()
