from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0049_prop_programs")]
    operations = [
        migrations.AddField("traderprofile", "device_policy", models.CharField(blank=True, default="", max_length=10, verbose_name="Device login", choices=[
            ("", "Site default"), ("multiple", "Multiple devices (up to the number below)"),
            ("single", "One at a time (a new sign-in signs the other device out)"), ("strict", "One device only (others refused until it signs out)")])),
        migrations.AddField("traderprofile", "max_devices", models.PositiveSmallIntegerField(default=0, verbose_name="Up to how many devices",
            help_text="With 'Multiple devices': how many may be signed in at once (0: no limit)")),
    ]
